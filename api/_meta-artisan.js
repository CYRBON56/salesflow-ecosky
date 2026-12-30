// api/_meta-artisan.js (18/12/2026)
// Prospects des formulaires Meta faits POUR UN ARTISAN client de l'espace artisan
// (ex. « Pouliquen TP - Devis terrassement Plérin »). Ils ne vont PAS dans les
// leads RMS / Skyeco : pas de SMS d'inscription Skyeco, pas de lien d'estimation RMS.
// Ils sont rangés dans artisan_contacts et renvoyés à l'artisan (mail + SMS),
// avec copie à RMS — comme les demandes de sa page vitrine (api/lead-artisan.js).
// Reconnaissance : le nom du formulaire contient le slug de l'artisan (ex. « pouliquen »).
import { sb, esc, envoyerMail, telInter, EMAIL_RMS } from "./_artisan-lib.js";
import { sendSms } from "./_sms.js";
import crypto from "node:crypto";

let cache = null;
export async function artisansActifs() {
  if (!cache) cache = (await sb("artisans_clients?actif=eq.true&select=id,entreprise,email,telephone,slug,sms_qualif")) || [];
  return cache;
}

export async function artisanDuFormulaire(nomFormulaire) {
  const n = String(nomFormulaire || "").toLowerCase();
  // Les comptes de démo/test ne captent jamais un formulaire réel.
  return (await artisansActifs()).find((a) => {
    const s = String(a.slug || "").toLowerCase();
    return s.length >= 5 && s !== "demo" && !s.includes("test") && n.includes(s);
  }) || null;
}

// Réponses aux questions de tri (clés « proprietaire » et « dans_zone » des formulaires).
// alerte : texte court pour le SMS à l'artisan, seulement s'il y a une réserve.
export function reponsesTri(champ) {
  const lire = (v, libelles) => (v ? libelles[String(v).toLowerCase()] || String(v) : null);
  const proprietaire = lire(champ.proprietaire, { oui: "oui", non: "non", achat_en_cours: "achat en cours" });
  const zone = lire(champ.dans_zone, { oui: "oui", non: "non", ne_sait_pas: "ne sait pas" });
  const alerte = [proprietaire && /^non/i.test(proprietaire) ? "pas propriétaire" : null, zone && /^non/i.test(zone) ? "hors zone" : null].filter(Boolean).join(", ") || null;
  return { proprietaire, zone, alerte };
}

// Retourne true si un nouveau contact a été créé, false s'il existait déjà.
export async function traiterProspectArtisan(artisan, form, lead, notifier) {
  const source = `meta:${lead.id}`;
  const deja = await sb(`artisan_contacts?source=eq.${encodeURIComponent(source)}&select=id`);
  if (deja && deja.length) return false;

  const champ = {};
  for (const f of lead.field_data || []) {
    const k = String(f.name || "").toLowerCase();
    if (k.endsWith("_verified")) continue;
    champ[k] = (f.values || []).join(", ").trim();
  }
  const nom = champ.full_name || [champ.first_name, champ.last_name].filter(Boolean).join(" ") || "Prospect Facebook";
  const telephone = champ.phone_number || champ.phone || "";
  // 18/12/2026 : les questions personnalisées ont des clés libres (ex. « quels_travaux_vous_intéressent_? »)
  const parCle = (re) => { const k = Object.keys(champ).find((x) => re.test(x)); return k ? champ[k] : null; };
  const commune = champ.commune || champ.city || champ.ville || parCle(/^(?!dans_zone).*(commune|ville|livraison|chantier)/) || null;
  const travaux = champ.type_travaux || parCle(/travaux/) || null;
  const surface = champ.surface || parCle(/surface/) || null;
  const delai = champ.delai || parCle(/d[ée]lai|quand/) || null;
  // 22/12/2026 : questions de tri « propriétaire ? » et « dans la zone ? »
  const { proprietaire, zone, alerte } = reponsesTri(champ);

  // 18/12/2026 : jeton du lien court skyeco.fr/p/<jeton> (SMS « précisez votre projet »)
  const jeton = crypto.randomBytes(6).toString("base64url");
  const cree = await sb("artisan_contacts", {
    method: "POST",
    body: JSON.stringify({
      jeton,
      artisan_id: artisan.id,
      nom, telephone,
      email: champ.email || champ["e-mail"] || champ.work_email || null,
      commune, travaux,
      message: [surface ? `Surface : ${surface}` : null, delai ? `Délai : ${delai}` : null, proprietaire ? `Propriétaire : ${proprietaire}` : null, zone ? `Dans la zone : ${zone}` : null, `Formulaire Facebook : ${form.name}`].filter(Boolean).join("\n"),
      consentement: true,
      source,
    }),
  });

  if (!notifier) return true; // rattrapage d'historique : pas de mail/SMS

  if (artisan.sms_qualif && telephone && cree?.[0]?.id) {
    await smsQualification(artisan, cree[0].id, jeton, nom, telephone).catch((e) => console.error("sms qualif:", e.message));
  }

  const lignes = [["Nom", nom], ["Téléphone", telephone], ["E-mail", champ.email || champ["e-mail"] || champ.work_email], ["Commune", commune], ["Travaux", travaux], ["Surface", surface], ["Délai", delai], ["Propriétaire", proprietaire], ["Dans la zone", zone]].filter(([, v]) => v);
  const tableau = `<table cellpadding="6" style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:15px">${lignes
    .map(([k, v]) => `<tr><td style="font-weight:bold;vertical-align:top">${k}</td><td>${esc(v)}</td></tr>`).join("")}</table>`;
  const sujet = `Nouveau contact : ${travaux || "travaux"} – ${commune || nom}`;

  await envoyerMail({
    to: EMAIL_RMS,
    subject: `[${artisan.entreprise}] ${sujet} (formulaire Facebook)`,
    html: `<p>Contact Facebook reçu et renvoyé à <b>${esc(artisan.entreprise)}</b>.</p>${tableau}`,
  });
  if (artisan.email) {
    await envoyerMail({
      to: artisan.email,
      subject: sujet,
      html: `<div style="font-family:Arial,sans-serif;font-size:15px">
        <h2 style="color:#c98a00;margin:0 0 10px">Nouveau contact pour vous</h2>
        ${tableau}
        <p style="margin-top:16px">Appelez-le vite : les clients contactés dans l'heure signent beaucoup plus souvent.</p>
        <p><a href="https://www.skyeco.fr/artisan.html?a=${encodeURIComponent(artisan.slug)}">Ouvrir mon espace</a></p>
      </div>`,
    });
  }
  if (artisan.telephone) {
    await sendSms(
      telInter(artisan.telephone),
      `Nouveau contact : ${nom}, ${telephone}${commune ? ", " + commune : ""}${travaux ? " – " + travaux : ""}${delai ? " (" + delai + ")" : ""}${alerte ? ". Attention : " + alerte : ""}. Rappelez-le vite !`
    );
  }
  return true;
}

// 18/12/2026 : SMS automatique au prospect, avec un lien vers une page à cases à cocher
// (public/projet.html, réponses par api/projet-reponse.js) pour préciser ses travaux.
// Pas d'accent hors alphabet SMS (ê, û…) : le SMS reste en 1-2 parties au lieu de 3-4.
export async function smsQualification(artisan, contactId, jeton, nom, telephone) {
  const tel = telInter(telephone);
  const stop = await sb(`sms_stop?telephone=eq.${encodeURIComponent(tel)}&select=telephone`);
  if (stop && stop.length) return false;
  const prenom = /prospect/i.test(nom) ? "" : String(nom).trim().split(/\s+/)[0];
  const texte = `Bonjour${prenom ? " " + prenom : ""}, vous avez contacté ${artisan.entreprise} via Facebook : vous avez certainement un projet à chiffrer. Dites-nous en 1 clic ce qu'il concerne : https://www.skyeco.fr/p/${jeton}`;
  const ok = await sendSms(tel, texte);
  await sb(`artisan_contacts?id=eq.${contactId}`, { method: "PATCH", prefer: "return=minimal",
    body: JSON.stringify({ qualif_envoye_at: new Date().toISOString() }) });
  await sb("artisan_messages", { method: "POST", prefer: "return=minimal",
    body: JSON.stringify({ artisan_id: artisan.id, contact_id: contactId, type: "sms_auto", texte, ok: !!ok }) });
  return ok;
}
