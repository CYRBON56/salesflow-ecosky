// api/inscription.js — 17/12/2026 : inscription libre depuis TikTok / la bio (page /inscription).
// L'artisan donne son SIRET et son portable → on vérifie l'entreprise dans le registre officiel,
// on prépare son espace (appli pré-remplie, vitrine, annonces Google et Facebook en brouillon),
// on lui envoie le lien par SMS et on l'emmène sur la visite guidée. Rien n'est publié tant qu'il n'a pas approvisionné.
import crypto from "node:crypto";
import { sb, telInter, ipDe, nbEssais, noterEssai, envoyerMail, esc, EMAIL_RMS } from "./_artisan-lib.js";
import { sendSms } from "./_sms.js";
import { specialite } from "./_specialites.js";
import { nomPropre, villePropre, annonce, motsPour, MOINS, registre, METIERS_ANNONCE } from "./campagne-auto.js";
import { chercherAvisGoogle } from "./_avis-google.js";
import { METIERS_INTENTION } from "./_intentions.js";

const BASE = "https://www.skyeco.fr"; // 18/12/2026 : liens sur skyeco.fr (relayés vers SalesFlow) plutôt que vercel.app, jugé « spam »
// Code APE → métier de la vitrine et des annonces
export function metierAPE(ape, nom) {
  const a = String(ape || "").replace(".", "");
  if (/^4312/.test(a) || /^4211|^4221|^4299/.test(a)) return "terrassement";
  if (/^4332/.test(a)) return "menuiserie";
  if (/^4322/.test(a)) return "chauffage";
  if (/^4329/.test(a)) return "isolation";
  if (/^8130/.test(a)) return "paysage";
  if (/^4120|^4399C|^4399/.test(a)) return /RENOV/i.test(nom) && !/MA[CÇ]ON/i.test(nom) ? "renovation" : "maconnerie";
  return "renovation";
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  const b = typeof req.body === "object" && req.body ? req.body : {};
  const ip = ipDe(req);
  if ((await nbEssais("inscription", ip, 60)) >= 6) return res.status(429).json({ ok: false, erreur: "Trop d'essais, réessayez dans une heure." });
  await noterEssai("inscription", ip);

  const siren = String(b.siret || "").replace(/\D/g, "").slice(0, 9);
  if (!/^\d{9}$/.test(siren)) return res.status(400).json({ ok: false, erreur: "Numéro SIRET non valide (14 chiffres)." });
  const tel = telInter(b.telephone || "");
  if (!/^\+33[67]\d{8}$/.test(tel)) return res.status(400).json({ ok: false, erreur: "Indiquez un numéro de portable (06 ou 07)." });
  if ((await sb(`sms_stop?telephone=eq.${encodeURIComponent(tel)}&select=telephone`) || []).length) return res.status(400).json({ ok: false, erreur: "Ce numéro a demandé à ne plus recevoir de SMS." });

  // Déjà un espace pour cette entreprise ?
  const [deja] = await sb(`artisans_clients?source_siren=eq.${siren}&select=id,actif,telephone,invitation_token,entreprise`) || [];
  if (deja) {
    if (deja.actif) return res.json({ ok: false, erreur: "Cette entreprise a déjà son espace : connectez-vous sur l'application.", connexion: true });
    // Par sécurité, le lien part au numéro déjà connu pour cette entreprise (s'il existe)
    const dest = deja.telephone || tel;
    if (!deja.telephone) await sb(`artisans_clients?id=eq.${deja.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ telephone: tel }) });
    await sendSms(dest, `Votre application Skyeco pour ${deja.entreprise} est prête : ${BASE}/e/${deja.invitation_token} STOP pour ne plus recevoir de messages.`);
    if (dest !== tel) return res.json({ ok: true, envoye_ailleurs: true, message: "Cette entreprise est déjà inscrite : nous avons renvoyé le lien au numéro de portable enregistré pour elle." });
    // 23/12/2026 : le lien n'est plus renvoyé à l'écran (SIRET et portable sont publics) : seul le téléphone le reçoit
    return res.json({ ok: true, message: "Votre application est déjà prête : nous venons de vous envoyer le lien par SMS." });
  }

  const e = await registre(siren);
  if (!e) return res.status(400).json({ ok: false, erreur: "Entreprise introuvable dans le registre officiel. Vérifiez le numéro SIRET." });
  if (e.etat_administratif !== "A") return res.status(400).json({ ok: false, erreur: "Cette entreprise est indiquée comme fermée dans le registre officiel." });

  const brut = e.nom_complet || e.nom_raison_sociale || "Mon entreprise";
  const ent = nomPropre(brut);
  const villeAudit = String(b.ville || "").replace(/[^\p{L}' -]/gu, "").trim().slice(0, 60);
  const ville = villeAudit || villePropre(e.siege?.libelle_commune || "");
  // 22/12/2026 : métier, ville et rayon choisis pendant l'audit gratuit (sinon : code APE et siège)
  const m = METIERS_INTENTION[b.metier] ? b.metier : metierAPE(e.activite_principale || e.siege?.activite_principale, brut);
  const sp = specialite(m, String(b.specialite || "")); // type de travaux à développer, choisi pendant l'audit
  const rayon = [10, 20, 30, 50, 70].includes(Number(b.rayon)) ? Number(b.rayon) : 30;
  const mAnnonce = METIERS_ANNONCE.includes(m) ? m : "renovation"; // 19/12/2026 : un jeu de textes par métier
  const base = ent.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "artisan";
  const slug = `${base}-${100 + Math.floor(Math.random() * 900)}`;
  const an = annonce(slug, ent, ville, mAnnonce);
  const fiche = {
    slug, entreprise: ent, telephone: tel, code_acces: crypto.randomBytes(16).toString("hex"), metiers: [m], zone: ville,
    adresse: e.siege?.adresse || ville, siret: e.siege?.siret || null, actif: false, prospect: true,
    invitation_token: crypto.randomBytes(18).toString("base64url"), source_siren: siren, invitation_video: "a", rayon_km: rayon,
    annonce: an, mots_cles_plus: sp ? sp.graines.join(", ") : motsPour(mAnnonce, ville), mots_cles_moins: MOINS,
  };
  try { fiche.avis_google = await chercherAvisGoogle({ entreprise: ent, ville }); } catch { /* facultatif */ }
  const [cree] = await sb("artisans_clients", { method: "POST", prefer: "return=representation", body: JSON.stringify(fiche) }) || [];
  if (!cree) return res.status(500).json({ ok: false, erreur: "Création impossible pour le moment, réessayez." });

  await sendSms(tel, `Votre application Skyeco pour ${ent} est prête. Gardez ce lien pour la retrouver : ${BASE}/e/${fiche.invitation_token} STOP pour ne plus recevoir de messages.`);
  await envoyerMail({ to: EMAIL_RMS, subject: `🎉 Nouvelle inscription Skyeco : ${ent}`,
    html: `<p><b>${esc(ent)}</b> (${esc(ville)}, SIRET ${esc(fiche.siret || siren)}) vient de créer son espace depuis la page d'inscription.<br>Portable : ${esc(tel)} · Métier : ${esc(m)}${sp ? " · Veut développer : <b>" + esc(sp.nom) + "</b>" : ""} · Source : ${esc(String(b.source || "direct").slice(0, 30))}</p>` }).catch(() => {});
  await sb(`audits_artisans?siren=eq.${siren}&artisan_id=is.null`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ artisan_id: cree.id, inscrit_le: new Date().toISOString() }) }).catch(() => {});
  return res.json({ ok: true, token: fiche.invitation_token, entreprise: ent });
}
