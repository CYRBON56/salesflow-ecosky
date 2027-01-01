// api/_artisan-lib.js
// Outils partagés de l'espace artisan (vente de contacts générés par la pub RMS).
import crypto from "crypto";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
const RESEND_API_KEY = process.env.RESEND_API_KEY;
const RESEND_FROM_EMAIL = process.env.RESEND_FROM_EMAIL || "estimation@ecoskybyrms.fr";

export const EMAIL_RMS = "infos@ecosky.fr";
export const PART_RMS = 0.3; // 30 % de gestion, 70 % de pub
// Offre de démarrage à 75 € HT (29/12/2026), arrêtée le 01/01/2027. Gardée seulement pour créditer un paiement déjà en cours.
// Lien Qonto commun à tous les artisans ; le crédit est rattaché par sync-paiements-qonto.js.
export const OFFRE_DEMARRAGE = { ht: 75, lien: "https://pay.qonto.com/payment-links/01a2c28d-628c-76b0-956f-4633398db26a?resource_id=01a2c28d-628d-791f-8f87-987cef663ff2" };
// Montants montrés à l'artisan : budget pub réel ramené au montant payé (÷ 0,70), pour que
// l'artisan retrouve exactement ce qu'il a versé (17/12/2026, avant : ×1,30 → 150 € affichés 136,50 €)
export const MAJORATION = 1 / (1 - PART_RMS);
// 27/12/2026 : le « maximum par jour » choisi par l'artisan compte en crédit (part comprise) ;
// voici ce qu'il faut mettre dans Google/Meta. Pouliquen garde ses montants, fixés à la main par Cyrille.
export const budgetEnCredit = (a) => a.slug !== "pouliquen";
export function budgetPubJour(a) {
  const max = Number(a.budget_jour || 10);
  return budgetEnCredit(a) ? Math.round(max * (1 - PART_RMS) * 100) / 100 : max;
}
export const affiche = (n) => Math.round((Number(n) || 0) * MAJORATION * 100) / 100;
export function soldeAffiche(s) {
  return { budget_pub: affiche(s.budget_pub), depense: affiche(s.depense), solde: affiche(s.solde) };
}
export function mouvementsAffiches(mouvements) {
  return (mouvements || []).map((m) => {
    const { part_rms, ...x } = m;
    if (m.type === "approvisionnement") return { ...x, montant: affiche(m.part_pub), part_pub: affiche(m.part_pub) };
    return { ...x, montant: affiche(m.montant) };
  });
}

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
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

// Le code d'accès n'est jamais stocké en clair.
export function hashCode(slug, code) {
  return crypto.createHash("sha256").update(`${slug}:${String(code).trim()}`).digest("hex");
}

// 23/12/2026 : empreinte lente et salée (scrypt) pour les codes des artisans : « s2:<sel>:<empreinte> ».
// Les anciens codes (SHA-256) restent acceptés et sont convertis à la prochaine connexion.
const scrypt = (texte, sel) => new Promise((ok, ko) => crypto.scrypt(texte, sel, 32, (e, k) => (e ? ko(e) : ok(k.toString("hex")))));
export async function hacherCode(slug, code) {
  const sel = crypto.randomBytes(16).toString("hex");
  return `s2:${sel}:${await scrypt(`${slug}:${String(code).trim()}`, sel)}`;
}
export async function verifierCode(slug, code, stocke) {
  const m = /^s2:([0-9a-f]{32}):([0-9a-f]{64})$/.exec(String(stocke || ""));
  return m ? egal(m[2], await scrypt(`${slug}:${String(code).trim()}`, m[1])) : egal(stocke, hashCode(slug, code));
}

// Adresse mail nettoyée, ou null si elle n'est pas valable
export function mailValide(v) {
  const m = String(v || "").trim().toLowerCase();
  return m.length <= 160 && /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(m) ? m : null;
}

export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")
    .slice(0, 3000);
}

export async function envoyerMail({ to, subject, html, replyTo, nomExpediteur = "Contacts chantier" }) {
  if (!RESEND_API_KEY || !to || (Array.isArray(to) && !to.length)) return false;
  const payload = {
    from: `${nomExpediteur} <${RESEND_FROM_EMAIL}>`,
    to: Array.isArray(to) ? to : [to],
    subject,
    html,
  };
  if (replyTo) payload.reply_to = replyTo;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!r.ok) console.error("Resend:", await r.text());
  return r.ok;
}

// Numéro français → format international pour Twilio
export function telInter(t) {
  const d = String(t || "").replace(/[^\d+]/g, "");
  if (d.startsWith("+")) return d;
  if (d.startsWith("0") && d.length === 10) return "+33" + d.slice(1);
  return d;
}

// 17/12/2026 : code maître Skyeco (accès à tous les espaces artisans), stocké haché dans app_secrets
export const hashMaitre = (code) => crypto.createHash("sha256").update(`maitre-skyeco:${String(code).trim()}`).digest("hex");
function egal(a, b) {
  const x = Buffer.from(String(a || ""), "utf8"), y = Buffer.from(String(b || ""), "utf8");
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}
export async function estCodeMaitre(code) {
  const rows = await sb("app_secrets?cle=eq.code_maitre_artisans&select=valeur");
  return egal(rows?.[0]?.valeur, hashMaitre(code));
}

// 17/12/2026 : l'artisan peut se connecter avec son numéro de portable à la place de l'identifiant
export async function slugDepuisIdentifiant(id) {
  const brut = String(id || "").trim();
  if (/[a-z]/i.test(brut)) return brut.toLowerCase();
  const chiffres = brut.replace(/\D/g, "");
  if (chiffres.length < 9 || chiffres.length > 13) return brut.toLowerCase();
  const fin = chiffres.slice(-9);
  const rows = await sb(`artisans_clients?telephone=not.is.null&select=slug,telephone,actif`) || [];
  const trouves = rows.filter((r) => String(r.telephone).replace(/\D/g, "").slice(-9) === fin);
  const actifs = trouves.filter((r) => r.actif);
  const choix = actifs.length ? actifs : trouves;
  return choix.length === 1 ? choix[0].slug : null; // plusieurs espaces sur le même numéro : identifiant obligatoire
}

export async function artisanParIdentifiants(slug, code) {
  if (!slug || !code) return null;
  slug = await slugDepuisIdentifiant(slug);
  if (!slug) return null;
  const rows = await sb(
    `artisans_clients?slug=eq.${encodeURIComponent(slug)}&select=*`
  );
  const a = rows && rows[0];
  if (!a) return null;
  // Un espace pas encore activé (brouillon de campagne) n'est ouvrable qu'avec le code maître
  if (a.actif && await verifierCode(slug, code, a.code_acces)) {
    if (!String(a.code_acces).startsWith("s2:")) {
      try { await sb(`artisans_clients?id=eq.${a.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ code_acces: await hacherCode(slug, code) }) }); }
      catch (e) { console.error("conversion code:", e.message); }
    }
    return a;
  }
  if (String(code).trim().length >= 12 && await estCodeMaitre(code)) { a._acces_maitre = true; return a; }
  return null;
}

export function soldeDepuis(mouvements) {
  let credit = 0, depense = 0, verse = 0, gestion = 0;
  for (const m of mouvements || []) {
    if (m.type === "approvisionnement") {
      verse += Number(m.montant) || 0;
      credit += Number(m.part_pub) || 0;
      gestion += Number(m.part_rms) || 0;
    } else if (m.type === "depense_pub") depense += Number(m.montant) || 0;
    else if (m.type === "ajustement") credit += Number(m.montant) || 0;
  }
  return {
    verse: +verse.toFixed(2),
    gestion: +gestion.toFixed(2),
    budget_pub: +credit.toFixed(2),
    depense: +depense.toFixed(2),
    solde: +(credit - depense).toFixed(2),
  };
}

// ---------- Sécurité (17/12/2026) ----------
export function ipDe(req) {
  return String(req.headers["x-forwarded-for"] || req.headers["x-real-ip"] || "").split(",")[0].trim() || "inconnue";
}
// Nombre d'essais d'un type pour une clé sur les N dernières minutes
export async function nbEssais(type, cle, minutes) {
  const depuis = new Date(Date.now() - minutes * 60000).toISOString();
  const rows = await sb(`securite_essais?type=eq.${encodeURIComponent(type)}&cle=eq.${encodeURIComponent(cle)}&le=gte.${depuis}&select=id`);
  return rows?.length || 0;
}
export async function noterEssai(type, cle) {
  await sb("securite_essais", { method: "POST", prefer: "return=minimal", body: JSON.stringify({ type, cle: String(cle).slice(0, 200) }) });
}
