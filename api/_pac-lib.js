// api/_pac-lib.js (04/12/2026) — outils communs « Chauffage Morbihan »
// (proposition des clients aux installateurs : choix des plus proches, messages, envoi SMS/mail)
import crypto from "crypto";
import { sb, envoyerSms, toE164, estMobile } from "./_appels-lib.js";

const RESEND_API_KEY = process.env.RESEND_API_KEY;
const RESEND_FROM_EMAIL = process.env.RESEND_FROM_EMAIL || "";
export const BASE = process.env.LANCEUR_BASE_URL || "https://salesflow-ecosky.vercel.app";
// Prix d'un client transmis (HT), hors premier client offert. Modifiable sans code (variable Vercel).
export const PRIX_CLIENT_HT = Number(process.env.PAC_PRIX_CLIENT_HT || 45);

export { sb, envoyerSms, toE164, estMobile };

export function km(a, b) {
  if (a.lat == null || a.lon == null || b.lat == null || b.lon == null) return null;
  const R = 6371, r = (x) => (x * Math.PI) / 180;
  const dLat = r(b.lat - a.lat), dLon = r(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

// Les installateurs les plus proches d'une demande (hors « stop », hors déjà sollicités)
export async function suggestions(demande, nb = 8) {
  const tous = await sb("pac_installateurs?actif=eq.true&stop=eq.false&select=id,nom,telephone,email,commune,code_postal,lat,lon,qualifications,nb_proposes,nb_acceptes,formule");
  const deja = await sb(`pac_propositions?demande_id=eq.${demande.id}&select=installateur_id`);
  const exclus = new Set((deja || []).map((x) => x.installateur_id));
  return tous
    .filter((i) => !exclus.has(i.id))
    .map((i) => ({ ...i, km: km(demande, i), mobile: estMobile(toE164(i.telephone)) }))
    .sort((x, y) => {
      // abonnés d'abord, puis distance (ou même code postal à défaut)
      if ((y.formule === "abonnement") !== (x.formule === "abonnement")) return y.formule === "abonnement" ? 1 : -1;
      const dx = x.km ?? (x.code_postal === demande.code_postal ? 0 : 999);
      const dy = y.km ?? (y.code_postal === demande.code_postal ? 0 : 999);
      return dx - dy;
    })
    .slice(0, nb);
}

export function resumeDemande(d) {
  const f = d.fiche || {};
  return [
    `Particulier à ${d.commune || "?"} (${d.code_postal || ""})`,
    `maison${d.surface ? " " + d.surface + " m²" : ""}`,
    d.chauffage_actuel && `chauffage actuel : ${d.chauffage_actuel}`,
    (f.delai || d.delai_projet) && `projet : ${f.delai || d.delai_projet}`,
    d.aide_mpr ? `aide MaPrimeRénov' estimée : ${d.aide_mpr} €` : null,
  ].filter(Boolean).join(", ");
}

function texteOffre(p) {
  return p.offert
    ? "Ce premier client vous est offert, pour juger sur pièce."
    : `Tarif : ${p.prix} € HT, facturé seulement si vous le prenez.`;
}

export function smsProposition(d, p) {
  return `Chauffage Morbihan : ${resumeDemande(d)}. Demande vérifiée, propriétaire, cherche un installateur de pompe à chaleur air/eau. Proposée à 3 installateurs RGE du secteur : le 1er qui confirme reçoit ses coordonnées. ${texteOffre(p)} Je prends ce client : ${BASE}/api/pac-reponse?t=${p.jeton} STOP pour ne plus recevoir.`;
}

export function mailProposition(d, p, inst) {
  const lien = `${BASE}/api/pac-reponse?t=${p.jeton}`;
  return {
    sujet: `Un client pour vous à ${d.commune || "proximité"} (pompe à chaleur)`,
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#14232b;line-height:1.5;max-width:560px">
<p>Bonjour${inst.nom ? " " + esc(inst.nom) : ""},</p>
<p>Un particulier du Morbihan vient de faire une demande vérifiée pour l'installation d'une <b>pompe à chaleur air/eau</b> :</p>
<p style="background:#fdeee5;border-radius:10px;padding:12px 14px">${esc(resumeDemande(d))}.</p>
<p>Nous la proposons à <b>3 installateurs RGE de son secteur</b>. Le premier qui confirme reçoit ses coordonnées et ses disponibilités pour une visite.</p>
<p>${esc(texteOffre(p))}</p>
<p><a href="${lien}" style="display:inline-block;background:#e8743b;color:#fff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:10px">Je prends ce client</a></p>
<p style="font-size:13px;color:#5b6b73">Chauffage Morbihan – service de mise en relation édité par RMS – Résine Marbre Sol, 23 route de Corn er Hoet, 56400 Brech. Vous recevez ce message car votre entreprise figure dans l'annuaire public des installateurs RGE pompes à chaleur du Morbihan. <a href="${lien}&stop=1">Ne plus recevoir de propositions</a>.</p>
</div>`,
  };
}

function esc(s) {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export async function envoyerMail(to, sujet, html) {
  if (!RESEND_API_KEY || !to) return false;
  const adresse = (RESEND_FROM_EMAIL.match(/<([^>]+)>/) || [null, RESEND_FROM_EMAIL])[1];
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: `Chauffage Morbihan <${adresse}>`, to: [to], reply_to: "infos@ecosky.fr", subject: sujet, html }),
  });
  if (!r.ok) console.error("pac mail:", await r.text());
  return r.ok;
}

export function nouveauJeton() {
  return crypto.randomBytes(16).toString("hex");
}
