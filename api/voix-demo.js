// api/voix-demo.js
// Agent de DÉMONSTRATION de Mon Assistant Pro (Skyeco), sur une ligne dédiée.
// Les prospects appellent pour essayer : l'agent répond à leurs questions (fonctions, prix),
// récupère prénom / métier / entreprise / numéro, puis propose l'inscription (lien par SMS)
// ou un rappel par l'équipe Skyeco. Résumé par SMS à Cyrille + demande dans l'administration
// Skyeco (map_rappels via la fonction map_demande_rappel, qui envoie aussi un mail à infos@).
// Même mécanique que api/voix-ia.js (Twilio Gather + Claude Haiku), table appels_demo.

import crypto from "crypto";
import { logSms } from "./_sms-log.js";
import { NUMEROS_AGENTS } from "./_appels-lib.js";
import { twimlDirect } from "./voix-campagne.js";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_FROM_NUMBER = process.env.TWILIO_FROM_NUMBER;
const TWILIO_TO_NUMBER = process.env.TWILIO_TO_NUMBER;
const MODELE = "claude-haiku-5-5";
const VOIX = "Polly.Lea-Neural"; // voix féminine, comme dans la pub (« appelez-la »)
const MAX_TOURS = 20;
// Numéros des campagnes d'appels (03/12/2026) : l'artisan rappelle l'agente qui l'a appelé
const VOIX_AGENTS = { lea: process.env.VOIX_LEA || "Polly.Lea-Neural", camille: process.env.VOIX_CAMILLE || "Google.fr-FR-Neural2-A", hugo: "Polly.Remi-Neural", simon: "Polly.Remi-Neural" };
const NOMS_AGENTS = { lea: "Léa", camille: "Camille", hugo: "Hugo", simon: "Simon" };
const HOMMES = ["hugo", "simon"];
function agentDuNumero(numero) {
  const n = NUMEROS_AGENTS[String(numero || "").replace(/\s/g, "")];
  return n ? n.agent : null;
}
function voixPour(numero) {
  const a = agentDuNumero(numero);
  return a ? VOIX_AGENTS[a] : VOIX;
}
function accueilPour(numero) {
  const a = agentDuNumero(numero);
  if (!a) return ACCUEIL;
  return `Bonjour, ${NOMS_AGENTS[a]}, de Skyeco ! Je vous ai sûrement appelé tout à l'heure pour vous présenter Skyeco, l'assistant pro des artisans. Merci de me rappeler ! Dites-moi votre métier, et je vous montre ce que je peux faire pour vous.`;
}
function contextePour(numero) {
  const a = agentDuNumero(numero);
  if (!a) return "[l'appel commence]";
  return `[l'appel commence. La personne RAPPELLE le numéro de ${NOMS_AGENTS[a]}, la commerciale de Skyeco qui l'avait appelée pour présenter l'assistant pro. Tu t'appelles ${NOMS_AGENTS[a]} pendant tout l'appel. Si elle veut un rendez-vous avec Cyrille Bon, le dirigeant, propose le lundi ou le vendredi entre 8 heures et 17 heures et mets "suite": "rappel" avec le créneau dans "quand_rappeler". Si elle demande à ne plus être appelée, excuse-toi, confirme que c'est noté et termine.]`;
}
// ---------- Conversation en direct (03/12/2026) ----------
// Tout appel entrant (ligne démo + numéros de campagne) tombe sur la même Léa que les appels
// sortants : voix naturelle, « secrétaire virtuelle qui cherche un employeur ».
const CAMPAGNE_ENTRANTS = process.env.CAMPAGNE_ENTRANTS || "a8020814-3c94-4ab4-8ead-1479036b9584";
// 04/12/2026 : numéro « Chauffage Morbihan » (particuliers, pompe à chaleur) : autre accueil, autre campagne
const CAMPAGNE_PAC = process.env.CAMPAGNE_PAC || "54902966-67ef-4cde-82ff-cd6c9a2acc13";
function accueilDirect(agentCle, rappel) {
  if (agentCle === "pac") {
    return rappel
      ? "Allô, bonjour, merci de me rappeler ! C'est Léa, de Chauffage Morbihan. Je vous ai appelé au sujet de votre simulation d'aides pour une pompe à chaleur. Vous avez deux minutes pour qu'on finalise votre demande ?"
      : "Bonjour, Chauffage Morbihan, Léa à l'appareil ! Vous appelez au sujet d'une pompe à chaleur ?";
  }
  const nom = NOMS_AGENTS[agentCle] || "Léa";
  const h = HOMMES.includes(agentCle);
  // Rappel « réflexe » : la personne voit un appel manqué et rappelle sans avoir écouté le message.
  // Il faut lui dire tout de suite pourquoi on l'a appelée, avec une question fermée pour la garder.
  if (rappel) return `Allô, bonjour, merci de me rappeler ! C'est ${nom}, je vous ai appelé tout à l'heure : je suis ${h ? "un secrétaire" : "une secrétaire"} qui cherche un patron artisan, pour 89 euros par mois. Vous me laissez trente secondes pour vous dire ce que je sais faire ?`;
  return `Allô, bonjour ! ${nom} à l'appareil, ${h ? "le secrétaire" : "la secrétaire"} qui cherche un employeur ! Merci de m'appeler. Mon salaire, c'est 89 euros par mois, et je travaille 7 jours sur 7, 24 heures sur 24. Vous êtes dans quel métier ?`;
}
async function debutDirect(req, p) {
  const tel = toE164(p.From);
  if (!tel) return null;
  const agentCle = agentDuNumero(p.To) || "lea";
  const rows = await sb(`appels_sortants?telephone=eq.${encodeURIComponent(tel)}&order=dernier_appel_at.desc.nullslast&limit=1&select=*`);
  let a = rows && rows[0];
  // Numéro Chauffage Morbihan : on ne reprend que la fiche de la campagne PAC
  if (agentCle === "pac" && a && a.campagne_id !== CAMPAGNE_PAC) {
    const r2 = await sb(`appels_sortants?telephone=eq.${encodeURIComponent(tel)}&campagne_id=eq.${CAMPAGNE_PAC}&limit=1&select=*`);
    a = r2 && r2[0];
  }
  const rappel = !!(a && a.campagne_id !== CAMPAGNE_ENTRANTS && a.dernier_appel_at);
  if (!a) {
    const cree = await sb("appels_sortants?on_conflict=campagne_id,telephone", {
      method: "POST", prefer: "resolution=merge-duplicates,return=representation",
      body: JSON.stringify({ campagne_id: agentCle === "pac" ? CAMPAGNE_PAC : CAMPAGNE_ENTRANTS, telephone: tel, statut: "converse", fiche: {}, historique: [] }),
    });
    a = cree && cree[0];
  }
  if (!a) return null;
  const accueil = accueilDirect(agentCle, rappel);
  const jeton = crypto.randomBytes(18).toString("hex");
  const fiche = { ...(a.fiche || {}), _entrant: true, _rappel: rappel };
  // Suivi des rappels : heure, délai depuis la fin de notre appel (réflexe < 3 min, après écoute au-delà).
  if (rappel) {
    const maintenant = Date.now();
    const finNotreAppel = new Date(a.dernier_appel_at).getTime() + (Number(a.duree) || 0) * 1000;
    const delai = Math.max(0, Math.round((maintenant - finNotreAppel) / 1000));
    fiche._rappel_debut = new Date(maintenant).toISOString();
    fiche._delai_rappel_s = delai;
    fiche._rappel_type = delai < 180 ? "reflexe" : "apres_ecoute";
    fiche._nb_rappels = (Number(fiche._nb_rappels) || 0) + 1;
  }
  delete fiche._resultat;
  const historique = [...(a.historique || []).slice(-20), { role: "assistant", content: accueil }];
  await sb(`appels_sortants?id=eq.${encodeURIComponent(a.id)}`, {
    method: "PATCH", prefer: "return=minimal",
    body: JSON.stringify({ relay_jeton: jeton, historique, fiche, notifie: false, statut: "converse", prochain_appel_at: null, updated_at: new Date().toISOString() }),
  });
  return twimlDirect(req, { ...a, fiche }, agentCle, accueil, jeton);
}

const INDICES = "Mon Assistant Pro, Skyeco, forfait, Starter, Pro, Premium, prix, tarif, essai, devis, factures, Pennylane, Dropbox, Google Drive, Gmail, Outlook, Facebook, Instagram, TikTok, artisan, plombier, électricien, paysagiste, maçon, menuisier, peintre, couvreur, carreleur, rappel, inscription";
const ACCUEIL = "Bonjour, je suis votre futur assistant Skyeco, l'Assistant Pro. Vous pouvez me parler comme à une personne, à n'importe quelle heure. Dites-moi quel est votre métier, et je vous explique ce que je peux faire pour vous.";
const CONSIGNES = "Tu es l'assistante de démonstration téléphonique de « Skyeco, l'Assistant Pro » (skyeco.fr) : une IA pour les artisans et petites entreprises. Tu es une femme, chaleureuse, claire, rassurante (accorde tes phrases au féminin). Tu parles français simple, comme au téléphone avec un artisan. Phrases courtes (2 ou 3 maximum par réponse ; si on te pose plusieurs questions, réponds à la première et propose de continuer), pas de listes, pas d'anglicismes. Tu ne dis jamais que tu es « virtuelle », mais si on te demande si tu es une IA, tu réponds honnêtement : oui, et c'est justement ce que l'artisan aura chez lui, à son image. Tu réponds à n'importe quelle heure, même la nuit.\n\nTON RÔLE : tu es « son futur assistant ». La personne vient de voir la publicité : l'appel est déjà le début de votre collaboration. Fais-lui parler de son métier et de son quotidien (ce qui lui prend du temps : téléphone, devis, mails, factures, relances, réseaux), puis explique concrètement ce que tu peux faire POUR LUI. S'il demande ce qu'il y aurait de plus intéressant à faire, propose les 2 ou 3 choses qui lui feraient gagner le plus de temps vu son métier. Récupère naturellement son prénom, son métier et son entreprise, et donne-lui envie de commencer l'essai gratuit.\n\nCE QUE FAIT L'ASSISTANT PRO AUJOURD'HUI (ne rien inventer au-delà) :\n- Il répond au téléphone à la place de l'artisan quand il ne peut pas décrocher, comme une vraie secrétaire, 24 heures sur 24, avec une voix féminine ou masculine au choix.\n- Il trie les appels : clients (nouveau projet, chantier en cours, urgence), fournisseurs, proches (famille, amis : il prend juste le message). Les démarcheurs sont remerciés poliment, et leur numéro est bloqué ensuite, sans déranger l'artisan.\n- Après chaque appel, l'artisan reçoit un compte rendu par SMS : qui a appelé, pourquoi, et quand le rappeler. Si son agenda Google est connecté, l'assistant propose au client un créneau libre, que l'artisan confirme.\n- Chaque matin, il trie les mails et envoie un résumé ; il range les factures d'achat et peut les envoyer au comptable ou à Pennylane.\n- Devis : l'artisan dicte sur le chantier (par exemple « haie de 20 mètres sur 3 »), l'assistant calcule et prépare le devis, dans Pennylane si l'artisan l'utilise, sinon dans son outil de devis intégré. Il retient les prix de l'artisan au fil du temps.\n- Il se branche sur les outils existants : Gmail, Outlook, Google Agenda, Google Drive, Pennylane. Rien ne part sans l'accord de l'artisan.\n- C'est l'artisan qui le forme : il lui explique sa façon de travailler, et l'assistant s'adapte et évolue avec lui.\nCE QUI ARRIVE ENSUITE (dis clairement que c'est « bientôt » ou « à venir ») : publications Facebook et Instagram préparées pour lui, gestion des publicités Google, Meta et TikTok, relance automatique des clients, transformation d'un devis signé en facture.\nSi on te pose une question dont la réponse n'est pas ici, dis honnêtement que l'équipe Skyeco lui répondra précisément, et propose un rappel.\n\nARGENT : n'en parle pas de toi-même. L'essai est gratuit pendant 7 jours, sans carte bancaire : on démarre doucement avec la formule de base, tout branché (téléphone, mails, agenda, devis). Les fonctions avancées (réseaux sociaux, avis Google, publicité) demandent des branchements spécifiques : elles s'activent dès l'abonnement. Sans abonnement au bout des 7 jours, l'assistante se met en pause et ses réglages sont gardés 30 jours. Ensuite, à chaque évolution, l'équipe conseille la formule la plus adaptée. Seulement si la personne insiste pour avoir les prix : formules sans engagement de 89, 159 ou 279 euros hors taxes par mois selon les besoins.\n\nDÉROULÉ :\n1. L'accueil est déjà dit. Écoute et réponds.\n2. Au fil de la conversation, demande naturellement (pas tout d'un coup) : son prénom, son métier, son entreprise, et combien d'appels il rate environ par semaine.\n3. Avant de finir, propose de commencer : on lui envoie le lien de l'essai gratuit par SMS, ou l'équipe Skyeco le rappelle pour tout brancher avec lui (demande alors le moment qui l'arrange). S'il appelle d'un fixe, demande un numéro de portable pour le SMS.\nBRUIT DE FOND : la ligne capte parfois une télé, une radio ou une autre personne. Si une phrase n'a aucun rapport avec ta question, ce n'est PAS l'appelant : ne raccroche jamais pour ça, dis « Pardon, il y avait un peu de bruit, je vous réécoute » et repose ta question. Ne classe en démarcheur que quelqu'un qui se présente clairement comme vendeur dès le début.\nSi une réponse te paraît incompréhensible ou vulgaire, c'est sûrement une erreur de reconnaissance vocale : fais simplement répéter ou épeler.\n4. Quand c'est fini, remercie, dis au revoir et mets \"termine\": true. Ne termine jamais sur une réponse floue.\n\nRÉPONDS UNIQUEMENT avec un objet JSON valide, sans texte autour :\n{\"reponse\": \"ce que tu dis à voix haute\",\n \"termine\": true ou false,\n \"fiche\": {\"prenom\": \"\", \"nom\": \"\", \"metier\": \"\", \"entreprise\": \"\", \"commune\": \"\", \"appels_semaine\": \"\",\n           \"forfait_conseille\": \"\", \"questions\": \"\", \"suite\": \"\", \"quand_rappeler\": \"\", \"telephone_sms\": \"\", \"interesse\": \"\"}}\n\"suite\" vaut \"inscription\", \"rappel\" ou \"rien\". \"interesse\" vaut \"oui\", \"peut-être\" ou \"non\". Dans \"fiche\", remets à chaque fois TOUT ce que tu sais déjà (laisse \"\" si inconnu).";

function xml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function baseUrl(req) {
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  return `https://${host}`;
}

function signatureValide(req) {
  if (!TWILIO_AUTH_TOKEN) return false;
  const sig = req.headers["x-twilio-signature"];
  if (!sig) return false;
  const url = baseUrl(req) + req.url;
  const params = req.body && typeof req.body === "object" ? req.body : {};
  const data = Object.keys(params)
    .sort()
    .reduce((acc, k) => acc + k + params[k], url);
  const attendu = crypto.createHmac("sha1", TWILIO_AUTH_TOKEN).update(Buffer.from(data, "utf-8")).digest("base64");
  try {
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(attendu));
  } catch {
    return false;
  }
}

async function sb(path, options = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: options.prefer || "return=representation",
    },
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
  const t = await res.text();
  return t ? JSON.parse(t) : null;
}

async function lireAppel(callSid) {
  const rows = await sb(`appels_demo?call_sid=eq.${encodeURIComponent(callSid)}&select=*`);
  return rows && rows[0];
}

async function enregistrerAppel(appel) {
  appel.updated_at = new Date().toISOString();
  await sb("appels_demo?on_conflict=call_sid", {
    method: "POST",
    prefer: "resolution=merge-duplicates,return=minimal",
    body: JSON.stringify(appel),
  });
}

async function envoyerSms(to, body, type) {
  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_FROM_NUMBER || !to) return false;
  let ok = false;
  try {
    const auth = Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString("base64");
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`, {
      method: "POST",
      headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ To: to, From: TWILIO_FROM_NUMBER, Body: body }).toString(),
    });
    ok = res.ok;
    if (!ok) console.error("voix-demo SMS:", await res.text());
  } catch (e) {
    console.error("voix-demo SMS:", e.message);
  }
  await logSms({ sms_type: type, destinataire: to, source: "demo_tel", message_body: body, twilio_success: ok });
  return ok;
}

function toE164(phone) {
  const d = String(phone || "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("33")) return "+" + d;
  if (d.startsWith("0") && d.length === 10) return "+33" + d.slice(1);
  return null;
}

function estMobile(e164) {
  return /^\+33[67]\d{8}$/.test(e164 || "");
}

async function demanderAClaude(historique) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: MODELE,
      max_tokens: 1200,
      system: CONSIGNES,
      messages: historique,
    }),
  });
  if (!res.ok) throw new Error(`Claude ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const texte = (data.content || []).map((c) => c.text || "").join("");
  const json = texte.slice(texte.indexOf("{"), texte.lastIndexOf("}") + 1);
  try {
    return JSON.parse(json);
  } catch (e) {
    // Réponse coupée ou mal formée : on garde au moins la phrase à dire, sans couper l'appel
    const m = texte.match(/"reponse"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    const dire = m ? m[1].replace(/\\n/g, " ").replace(/\\"/g, '"') : texte.replace(/[{}"]/g, " ").trim().slice(0, 400);
    if (!dire) throw e;
    return { reponse: dire, termine: false, fiche: {} };
  }
}


// ---------- TwiML ----------
function twimlEcoute(req, texte, voix = VOIX) {
  const action = `${baseUrl(req)}/api/voix-demo?etape=tour`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" language="fr-FR" profanityFilter="false" speechTimeout="auto" timeout="8" hints="${xml(INDICES)}" action="${xml(action)}" method="POST">
    <Say voice="${voix}" language="fr-FR">${xml(texte)}</Say>
  </Gather>
  <Redirect method="POST">${xml(action)}</Redirect>
</Response>`;
}
function twimlFin(texte, voix = VOIX) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${voix}" language="fr-FR">${xml(texte)}</Say>
  <Hangup/>
</Response>`;
}

// ---------- fin d'appel ----------
async function cloturer(appel) {
  if (appel.notifie) return;
  const f = appel.fiche || {};
  const appelant = toE164(appel.appelant);
  const portable = toE164(f.telephone_sms) || appelant;
  const aParle = (appel.historique || []).some((m) => m.role === "user" && !String(m.content).startsWith("[silence"));
  const qui = [f.prenom, f.nom].filter(Boolean).join(" ") || "Prospect démo";
  const resume = aParle
    ? [
        `DÉMO Mon Assistant Pro – ${qui}`,
        f.metier,
        f.entreprise && `(${f.entreprise})`,
        f.commune,
        `Tél : ${portable || "?"}`,
        f.interesse && `Intéressé : ${f.interesse}`,
        f.forfait_conseille && `Forfait : ${f.forfait_conseille}`,
        f.suite && `Suite : ${f.suite}${f.quand_rappeler ? " " + f.quand_rappeler : ""}`,
        f.questions && `Questions : ${f.questions}`,
      ].filter(Boolean).join(" · ")
    : `DÉMO Mon Assistant Pro : appel sans échange${appelant ? " – " + appelant : ""}`;
  await envoyerSms(TWILIO_TO_NUMBER, resume.slice(0, 600), "demo_map_cyrille");

  if (aParle && portable) {
    try {
      await fetch(`${SUPABASE_URL}/rest/v1/rpc/map_demande_rappel`, {
        method: "POST",
        headers: { apikey: SUPABASE_SERVICE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          p_nom: qui,
          p_entreprise: [f.entreprise, f.metier].filter(Boolean).join(" – "),
          p_telephone: portable,
          p_creneau: f.suite === "rappel" ? (f.quand_rappeler || "à rappeler") : (f.suite === "inscription" ? "s'inscrit seul (lien envoyé)" : "démo téléphonique"),
          p_message: ["Appel à la ligne de démonstration.", f.interesse && `Intéressé : ${f.interesse}`, f.forfait_conseille && `Forfait conseillé : ${f.forfait_conseille}`, f.appels_semaine && `Appels/semaine : ${f.appels_semaine}`, f.questions && `Questions : ${f.questions}`].filter(Boolean).join("\n"),
          p_source: "demo_tel",
        }),
      });
    } catch (e) { console.error("voix-demo rappel:", e.message); }
  }

  if (aParle && estMobile(portable) && f.interesse !== "non") {
    const txt = f.suite === "rappel"
      ? "Skyeco : merci pour votre appel ! L'équipe vous rappelle comme convenu. Découvrir Skyeco l'Assistant Pro : https://www.skyeco.fr/mon-assistant-pro/?src=demo-tel"
      : "Skyeco : merci d'avoir essayé Skyeco l'Assistant Pro ! Créez votre compte (essai gratuit) : https://www.skyeco.fr/mon-assistant-pro/?src=demo-tel";
    await envoyerSms(portable, txt, "demo_map_prospect");
  }
  appel.notifie = true;
  appel.termine = true;
  await enregistrerAppel(appel);
}

// ---------- handler ----------
export default async function handler(req, res) {
  // Test interne (sans téléphone) : GET ?test=texte avec Authorization: Bearer CRON_SECRET
  if (req.method === "GET" && req.query && req.query.test && process.env.CRON_SECRET && req.headers.authorization === `Bearer ${process.env.CRON_SECRET}`) {
    try {
      const r = await demanderAClaude([{ role: "user", content: "[l'appel commence]" }, { role: "assistant", content: JSON.stringify({ reponse: ACCUEIL, termine: false, fiche: {} }) }, { role: "user", content: String(req.query.test) }]);
      return res.status(200).json(r);
    } catch (e) { return res.status(500).json({ erreur: e.message }); }
  }
  if (req.method !== "POST") return res.status(405).send("Méthode non autorisée");
  if (!signatureValide(req)) return res.status(403).send("Signature invalide");
  const etape = (req.query && req.query.etape) || "debut";
  const p = req.body || {};
  const callSid = p.CallSid;
  res.setHeader("Content-Type", "text/xml; charset=utf-8");
  try {
    if (etape === "fin") {
      const appel = await lireAppel(callSid);
      if (appel) await cloturer(appel);
      return res.status(200).send("<Response/>");
    }
    if (etape === "debut") {
      try {
        const direct = await debutDirect(req, p);
        if (direct) return res.status(200).send(direct);
      } catch (e) { console.error("voix-demo direct:", e.message); }
      // Secours : ancien mode (voix de synthèse + Gather)
      const accueil = accueilPour(p.To);
      await enregistrerAppel({ call_sid: callSid, appelant: p.From || null, numero_appele: p.To || null,
        historique: [{ role: "assistant", content: JSON.stringify({ reponse: accueil, termine: false, fiche: {} }) }], fiche: {} });
      return res.status(200).send(twimlEcoute(req, accueil, voixPour(p.To)));
    }
    const appel = (await lireAppel(callSid)) || { call_sid: callSid, appelant: p.From || null, numero_appele: p.To || null, historique: [], fiche: {}, silences: 0 };
    const voix = voixPour(appel.numero_appele || p.To);
    const parole = String(p.SpeechResult || "").trim();
    if (!parole) {
      appel.silences = (appel.silences || 0) + 1;
      if (appel.silences >= 2) {
        await enregistrerAppel(appel); await cloturer(appel);
        return res.status(200).send(twimlFin("Je ne vous entends plus. Retrouvez votre future assistante sur skyeco point f r. À bientôt !", voix));
      }
      await enregistrerAppel(appel);
      return res.status(200).send(twimlEcoute(req, "Pardon, je ne vous ai pas entendu. Vous pouvez répéter ?", voix));
    }
    appel.historique = [...(appel.historique || []), { role: "user", content: parole }];
    const nbTours = appel.historique.filter((m) => m.role === "user").length;
    let ia;
    try {
      const msgs = appel.historique[0] && appel.historique[0].role === "assistant" ? [{ role: "user", content: contextePour(appel.numero_appele) }, ...appel.historique] : appel.historique;
      ia = await demanderAClaude(msgs);
    } catch (e) {
      console.error("voix-demo Claude:", e.message);
      ia = { reponse: "Je note vos coordonnées, l'équipe Skyeco vous rappelle très vite. Au revoir !", termine: true, fiche: appel.fiche };
    }
    const nouv = Object.fromEntries(Object.entries(ia.fiche || {}).filter(([, v]) => v !== "" && v != null));
    appel.fiche = { ...(appel.fiche || {}), ...nouv };
    appel.historique.push({ role: "assistant", content: JSON.stringify(ia) });
    const fini = ia.termine || nbTours >= MAX_TOURS;
    await enregistrerAppel(appel);
    if (fini) { await cloturer(appel); return res.status(200).send(twimlFin(ia.reponse || "Merci et à bientôt sur skyeco point f r !", voix)); }
    return res.status(200).send(twimlEcoute(req, ia.reponse, voix));
  } catch (e) {
    console.error("voix-demo:", e.message);
    return res.status(200).send(twimlFin("Désolé, un petit souci technique. Retrouvez-moi sur skyeco point f r. À bientôt !"));
  }
}
