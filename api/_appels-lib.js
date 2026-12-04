// api/_appels-lib.js (03/12/2026)
// Moteur du lanceur de campagnes d'appels sortants Twilio (Léa / Camille).
// Utilisé par api/campagne-appels.js (écran /appels.html), api/voix-campagne.js
// (conversation + fin d'appel) et api/cron/lanceur-appels.js (relance toutes les 2 min).
//
// Principe : une campagne « active » garde N appels en même temps. Dès qu'un appel
// se termine, Twilio prévient /api/voix-campagne?etape=statut, qui relance le suivant.
// Garde-fous : jours et plages horaires, quota par jour, nombre de tentatives,
// liste d'opposition (appels_opposition), pause automatique si personne n'est intéressé.

import crypto from "crypto";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_FROM_NUMBER = process.env.TWILIO_FROM_NUMBER;
export const TWILIO_TO_NUMBER = process.env.TWILIO_TO_NUMBER;

// Numéros Twilio réservés aux campagnes (achetés le 03/12/2026) : chacun a son agente,
// pour ne pas se tromper. Quand un artisan rappelle l'un de ces numéros, c'est la même
// agente qui répond (api/voix-demo.js).
export const NUMEROS_AGENTS = {
  "+33219121380": { agent: "lea", nom: "Léa 1" },
  "+33219124568": { agent: "lea", nom: "Léa 2" },
  "+33219123030": { agent: "lea", nom: "Léa 3" },
  "+33219121377": { agent: "lea", nom: "Léa 4" },
  // 04/12/2026 : numéro dédié à « Chauffage Morbihan » (rappel des particuliers qui ont simulé
  // leurs aides pompe à chaleur). Quand un particulier rappelle ce numéro, c'est Léa de
  // Chauffage Morbihan qui répond, pas la Léa de Skyeco.
  "+33219122380": { agent: "pac", nom: "Chauffage Morbihan" },
  "+33219124453": { agent: "camille", nom: "Camille 1" },
  "+33219122838": { agent: "camille", nom: "Camille 2" },
  "+33219123324": { agent: "camille", nom: "Camille 3" },
  "+33219123100": { agent: "hugo", nom: "Hugo" },
  "+33219122982": { agent: "simon", nom: "Simon" },
};

// Statuts qui peuvent encore être (re)tentés
export const A_RETENTER = ["a_appeler", "pas_de_reponse", "occupe", "messagerie"];

export async function sb(path, options = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: options.prefer || "return=representation",
      ...(options.headers || {}),
    },
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
  const t = await res.text();
  return t ? JSON.parse(t) : null;
}

export function toE164(phone) {
  const d = String(phone || "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("33") && d.length === 11) return "+" + d;
  if (d.startsWith("0") && d.length === 10) return "+33" + d.slice(1);
  return null;
}

export function estMobile(e164) {
  return /^\+33[67]\d{8}$/.test(e164 || "");
}

export function baseUrl(req) {
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  return `https://${host}`;
}

export function signatureTwilioValide(req) {
  if (!TWILIO_AUTH_TOKEN) return false;
  const sig = req.headers["x-twilio-signature"];
  if (!sig) return false;
  const url = baseUrl(req) + req.url;
  const params = req.body && typeof req.body === "object" ? req.body : {};
  const data = Object.keys(params).sort().reduce((acc, k) => acc + k + params[k], url);
  const attendu = crypto.createHmac("sha1", TWILIO_AUTH_TOKEN).update(Buffer.from(data, "utf-8")).digest("base64");
  try {
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(attendu));
  } catch {
    return false;
  }
}

export async function twilio(path, params, method = "POST") {
  const auth = Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString("base64");
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}${path}`, {
    method,
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: params ? new URLSearchParams(params).toString() : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

export async function envoyerSms(to, body, from) {
  if (!TWILIO_ACCOUNT_SID || !to) return false;
  const r = await twilio("/Messages.json", { To: to, From: from || TWILIO_FROM_NUMBER, Body: body });
  if (!r.ok) console.error("appels SMS:", JSON.stringify(r.data));
  try {
    await sb("sms_log", {
      method: "POST", prefer: "return=minimal",
      body: JSON.stringify({ sms_type: "campagne_appels", destinataire: to, source: "lanceur-appels", message_body: body, twilio_success: r.ok }),
    });
  } catch (e) { /* le journal SMS ne doit jamais bloquer */ }
  return r.ok;
}

// ---------- horaires (heure de Paris) ----------
export function maintenantParis() {
  const parts = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false,
    year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t)?.value;
  const jours = { "lun.": 1, "mar.": 2, "mer.": 3, "jeu.": 4, "ven.": 5, "sam.": 6, "dim.": 7 };
  return {
    jour: jours[get("weekday")] || 0,
    minutes: parseInt(get("hour"), 10) * 60 + parseInt(get("minute"), 10),
    date: `${get("year")}-${get("month")}-${get("day")}`,
  };
}

export function dansLesHoraires(c) {
  const { jour, minutes } = maintenantParis();
  const jours = String(c.jours || "1,2,3,4,5").split(",").map((x) => parseInt(x, 10));
  if (!jours.includes(jour)) return false;
  return String(c.plages || "").split(",").some((pl) => {
    const m = pl.trim().match(/^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/);
    if (!m) return false;
    const deb = +m[1] * 60 + +m[2];
    const fin = +m[3] * 60 + +m[4];
    return minutes >= deb && minutes < fin;
  });
}

// Début de la journée (minuit heure de Paris) en ISO, pour compter les appels du jour
function debutJourneeIso() {
  const { date } = maintenantParis();
  const d = new Date(`${date}T00:00:00Z`);
  const offset = new Date(d.toLocaleString("en-US", { timeZone: "Europe/Paris" })) - new Date(d.toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(d.getTime() - offset).toISOString();
}

// ---------- statistiques ----------
export async function stats(campagneId) {
  const rows = await sb(`appels_sortants?campagne_id=eq.${campagneId}&select=statut,tentatives,dernier_appel_at,approche`);
  const s = { total: rows.length, par_statut: {}, appeles: 0, decroches: 0, positifs: 0, aujourdhui: 0, approches: {} };
  const debut = debutJourneeIso();
  for (const r of rows) {
    s.par_statut[r.statut] = (s.par_statut[r.statut] || 0) + 1;
    if (r.tentatives > 0) s.appeles++;
    if (["converse", "interesse", "rdv", "rappeler", "refus", "stop"].includes(r.statut)) s.decroches++;
    if (["interesse", "rdv", "rappeler"].includes(r.statut)) s.positifs++;
    if (r.dernier_appel_at && r.dernier_appel_at >= debut) s.aujourdhui++;
    if (r.approche) {
      const ap = (s.approches[r.approche] ||= { decroches: 0, positifs: 0 });
      if (["converse", "interesse", "rdv", "rappeler", "refus", "stop"].includes(r.statut)) ap.decroches++;
      if (["interesse", "rdv", "rappeler"].includes(r.statut)) ap.positifs++;
    }
  }
  return s;
}

// ---------- lancement des appels ----------
// Remet en file les appels restés « en cours » plus de 15 min (appel perdu)
async function nettoyerAppelsPerdus(campagneId) {
  const limite = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  await sb(`appels_sortants?campagne_id=eq.${campagneId}&statut=eq.en_cours&dernier_appel_at=lt.${limite}`, {
    method: "PATCH", prefer: "return=minimal",
    body: JSON.stringify({ statut: "pas_de_reponse", updated_at: new Date().toISOString() }),
  });
}

async function numerosOpposes(telephones) {
  if (!telephones.length) return new Set();
  const liste = telephones.map((t) => `"${t}"`).join(",");
  const rows = await sb(`appels_opposition?telephone=in.(${encodeURIComponent(liste)})&select=telephone`);
  return new Set((rows || []).map((r) => r.telephone));
}

async function lancerUnAppel(c, a, base) {
  const from = c.numero_depart || TWILIO_FROM_NUMBER;
  const maintenant = new Date().toISOString();
  // On « réserve » le numéro avant d'appeler (évite qu'il parte deux fois)
  const reserve = await sb(`appels_sortants?id=eq.${a.id}&statut=eq.${a.statut}`, {
    method: "PATCH",
    body: JSON.stringify({ statut: "en_cours", tentatives: (a.tentatives || 0) + 1, dernier_appel_at: maintenant, historique: [], updated_at: maintenant }),
  });
  if (!reserve || !reserve.length) return null;
  const r = await twilio("/Calls.json", {
    To: a.telephone,
    From: from,
    Url: `${base}/api/voix-campagne?etape=debut&appel=${a.id}`,
    Method: "POST",
    StatusCallback: `${base}/api/voix-campagne?etape=statut&appel=${a.id}`,
    StatusCallbackMethod: "POST",
    StatusCallbackEvent: "completed",
    MachineDetection: "DetectMessageEnd",
    AsyncAmd: "true",
    AsyncAmdStatusCallback: `${base}/api/voix-campagne?etape=amd&appel=${a.id}`,
    AsyncAmdStatusCallbackMethod: "POST",
    Timeout: "25",
  });
  if (!r.ok) {
    console.error("lancer appel:", JSON.stringify(r.data));
    await sb(`appels_sortants?id=eq.${a.id}`, {
      method: "PATCH", prefer: "return=minimal",
      body: JSON.stringify({ statut: "echec", resume: `Twilio : ${r.data.message || "erreur"}`, updated_at: new Date().toISOString() }),
    });
    return { erreur: r.data.message || "erreur Twilio" };
  }
  await sb(`appels_sortants?id=eq.${a.id}`, {
    method: "PATCH", prefer: "return=minimal",
    body: JSON.stringify({ call_sid: r.data.sid }),
  });
  return { sid: r.data.sid };
}

// Lance les appels nécessaires pour une campagne (jusqu'à « simultanes » en cours)
export async function avancerCampagne(c, base) {
  if (c.statut !== "active") return { campagne: c.nom, lances: 0, raison: "pas active" };
  if (!dansLesHoraires(c)) return { campagne: c.nom, lances: 0, raison: "hors horaires" };
  await nettoyerAppelsPerdus(c.id);

  const s = await stats(c.id);
  // Arrêt automatique si ça ne prend pas
  if (c.arret_auto_apres > 0 && s.decroches >= c.arret_auto_apres && s.positifs === 0) {
    await sb(`campagnes_appels?id=eq.${c.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ statut: "pause" }) });
    await envoyerSms(TWILIO_TO_NUMBER, `Lanceur d'appels : campagne « ${c.nom} » mise en PAUSE automatiquement — ${s.decroches} personnes ont décroché, aucune intéressée. À revoir avant de relancer.`);
    return { campagne: c.nom, lances: 0, raison: "pause auto (aucun intéressé)" };
  }
  if (s.aujourdhui >= c.max_par_jour) return { campagne: c.nom, lances: 0, raison: "quota du jour atteint" };

  const enCours = s.par_statut.en_cours || 0;
  let places = Math.min(c.simultanes - enCours, c.max_par_jour - s.aujourdhui);
  if (places <= 0) return { campagne: c.nom, lances: 0, raison: "déjà assez d'appels en cours" };

  const maintenant = new Date().toISOString();
  const candidats = await sb(
    `appels_sortants?campagne_id=eq.${c.id}&statut=in.(${A_RETENTER.join(",")})&tentatives=lt.${c.max_tentatives}` +
    `&or=(prochain_appel_at.is.null,prochain_appel_at.lte.${maintenant})&order=tentatives.asc,created_at.asc&limit=${places + 10}&select=*`
  );
  if (!candidats.length) {
    if (enCours === 0) {
      await sb(`campagnes_appels?id=eq.${c.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ statut: "terminee" }) });
      await envoyerSms(TWILIO_TO_NUMBER, `Lanceur d'appels : campagne « ${c.nom} » terminée. ${s.appeles} numéros appelés, ${s.decroches} décrochés, ${s.positifs} intéressés.`);
      return { campagne: c.nom, lances: 0, raison: "terminée" };
    }
    return { campagne: c.nom, lances: 0, raison: "plus rien à appeler pour l'instant" };
  }
  const opposes = await numerosOpposes(candidats.map((x) => x.telephone));
  let lances = 0;
  const erreurs = [];
  for (const a of candidats) {
    if (places <= 0) break;
    if (opposes.has(a.telephone)) {
      await sb(`appels_sortants?id=eq.${a.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ statut: "stop", resume: "Numéro sur la liste d'opposition" }) });
      continue;
    }
    const r = await lancerUnAppel(c, a, base);
    if (r && r.sid) { lances++; places--; }
    else if (r && r.erreur) erreurs.push(r.erreur);
  }
  return { campagne: c.nom, lances, erreurs };
}

export async function avancerToutes(base) {
  const campagnes = await sb("campagnes_appels?statut=eq.active&select=*");
  const res = [];
  for (const c of campagnes) {
    try { res.push(await avancerCampagne(c, base)); }
    catch (e) { res.push({ campagne: c.nom, erreur: e.message }); }
  }
  return res;
}
