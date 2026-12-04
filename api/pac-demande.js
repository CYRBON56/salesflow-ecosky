// api/pac-demande.js (04/12/2026)
// « Chauffage Morbihan » : page publique public/chauffage-morbihan.html.
// Un particulier du Morbihan simule ses aides pour une pompe à chaleur air/eau, vérifie son
// numéro par code SMS (Twilio Verify), accepte d'être recontacté par des installateurs partenaires.
//
//   POST {action:"code", telephone}                → envoie le code SMS
//   POST {action:"valider", telephone, code, ...}  → vérifie le code, enregistre la demande
//        (table pac_demandes), prévient Cyrille par SMS, et met le numéro dans la campagne
//        d'appels « Chauffage Morbihan » : Léa le rappelle dans les minutes qui suivent
//        (pendant les plages de la campagne) pour qualifier le projet.
import { sb, toE164, envoyerSms, avancerCampagne, TWILIO_TO_NUMBER, baseUrl } from "./_appels-lib.js";

const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_VERIFY_SERVICE_SID = process.env.TWILIO_VERIFY_SERVICE_SID;
const CAMPAGNE_PAC = process.env.CAMPAGNE_PAC || "54902966-67ef-4cde-82ff-cd6c9a2acc13";

// Plafonds de revenus MaPrimeRénov' hors Île-de-France (revenu fiscal de référence N-1),
// source service-public.fr (vérifié le 04/12/2026) : bleu / jaune / violet, 1 à 5 personnes.
const PLAFONDS = {
  bleu: [17363, 25393, 30540, 35676, 40835], bleuSup: 5151,
  jaune: [22259, 32553, 39148, 45735, 52348], jauneSup: 6598,
  violet: [31185, 45842, 55196, 64550, 73907], violetSup: 9357,
};
// MaPrimeRénov' par geste, pompe à chaleur air/eau (2026)
const AIDE_PAC_AIR_EAU = { bleu: 5000, jaune: 4000, violet: 3000, rose: 0 };

export function profilRevenus(nb, rfr) {
  const n = Math.max(1, Math.min(12, parseInt(nb, 10) || 1));
  const r = Number(rfr);
  if (!Number.isFinite(r) || r < 0) return null;
  const plafond = (cle) => n <= 5 ? PLAFONDS[cle][n - 1] : PLAFONDS[cle][4] + (n - 5) * PLAFONDS[cle + "Sup"];
  if (r <= plafond("bleu")) return "bleu";
  if (r <= plafond("jaune")) return "jaune";
  if (r <= plafond("violet")) return "violet";
  return "rose";
}

function texte(v, max = 120) {
  return String(v == null ? "" : v).replace(/[<>]/g, "").trim().slice(0, max) || null;
}

async function verify(path, params) {
  const auth = Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString("base64");
  const r = await fetch(`https://verify.twilio.com/v2/Services/${TWILIO_VERIFY_SERVICE_SID}/${path}`, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString(),
  });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, data };
}

export default async function handler(req, res) {
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ erreur: "POST uniquement" });
  const b = req.body || {};
  if (b.site_web) return res.status(200).json({ ok: true }); // champ piège anti-robots

  const tel = toE164(b.telephone);
  if (!tel || !/^\+33[67]\d{8}$/.test(tel)) {
    return res.status(400).json({ erreur: "Merci d'indiquer un numéro de portable valide (06 ou 07)." });
  }

  try {
    if (b.action === "code") {
      const r = await verify("Verifications", { To: tel, Channel: "sms", Locale: "fr" });
      if (!r.ok) {
        console.error("pac-demande code:", JSON.stringify(r.data));
        return res.status(400).json({ erreur: "Impossible d'envoyer le code. Vérifiez le numéro." });
      }
      return res.status(200).json({ ok: true });
    }

    if (b.action !== "valider") return res.status(400).json({ erreur: "Action inconnue" });

    // 1. Code SMS
    const code = String(b.code || "").replace(/\D/g, "");
    if (!code) return res.status(400).json({ erreur: "Saisissez le code reçu par SMS." });
    const v = await verify("VerificationCheck", { To: tel, Code: code });
    if (!v.ok || v.data.status !== "approved") return res.status(400).json({ erreur: "Code incorrect ou expiré." });

    // 2. Consentement obligatoire
    if (b.consentement !== true) return res.status(400).json({ erreur: "Merci de cocher la case d'accord pour être recontacté." });

    // 3. Calcul de l'aide côté serveur (on ne se fie pas au navigateur)
    const cp = String(b.code_postal || "").replace(/\D/g, "").slice(0, 5);
    const nb = parseInt(b.nb_personnes, 10) || null;
    const rfr = b.revenu_fiscal === "" || b.revenu_fiscal == null ? null : Math.round(Number(b.revenu_fiscal));
    const profil = rfr != null && nb ? profilRevenus(nb, rfr) : null;
    const eligible = b.proprietaire === true && b.logement === "maison" && b.plus_15_ans === true;
    const aide = profil && eligible ? AIDE_PAC_AIR_EAU[profil] : null;

    const demande = {
      prenom: texte(b.prenom, 60), nom: texte(b.nom, 80), telephone: tel, email: texte(b.email, 120),
      code_postal: cp || null, commune: texte(b.commune, 80),
      logement: texte(b.logement, 20), proprietaire: b.proprietaire === true,
      chauffage_actuel: texte(b.chauffage_actuel, 40), surface: parseInt(b.surface, 10) || null,
      nb_personnes: nb, revenu_fiscal: rfr, profil_revenus: profil, aide_mpr: aide,
      delai_projet: texte(b.delai_projet, 40),
      consentement: true,
      consentement_texte: texte(b.consentement_texte, 500),
      source: texte(b.source, 40), utm_source: texte(b.utm_source, 80), utm_campaign: texte(b.utm_campaign, 120),
      fbclid: texte(b.fbclid, 300), gclid: texte(b.gclid, 300),
      statut: "verifie",
      fiche: { plus_15_ans: b.plus_15_ans === true },
    };
    // Position approximative (centre de la commune) pour trouver les installateurs les plus proches
    try {
      const g = await fetch(`https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(demande.commune || cp)}&postcode=${cp}&type=municipality&limit=1`);
      const gj = await g.json();
      const c = gj.features && gj.features[0] && gj.features[0].geometry.coordinates;
      if (c) { demande.lon = c[0]; demande.lat = c[1]; }
    } catch (e) { /* sans position, le tri se fera par code postal */ }
    const horsZone = cp && !cp.startsWith("56");
    if (horsZone) demande.statut = "hors_zone";

    let enr;
    try {
      enr = await sb("pac_demandes", { method: "POST", body: JSON.stringify(demande) });
    } catch (e) {
      // Même numéro le même jour : on met à jour la demande existante
      if (!String(e.message).includes("23505")) throw e;
      const ex = await sb(`pac_demandes?telephone=eq.${encodeURIComponent(tel)}&order=created_at.desc&limit=1&select=id`);
      enr = await sb(`pac_demandes?id=eq.${ex[0].id}`, { method: "PATCH", body: JSON.stringify({ ...demande, updated_at: new Date().toISOString() }) });
    }
    const d = enr && enr[0];

    // 4. SMS à Cyrille
    const lignes = [
      `CHAUFFAGE MORBIHAN – nouvelle demande${horsZone ? " (HORS 56)" : ""}`,
      [demande.prenom, demande.nom].filter(Boolean).join(" ") + ` – ${tel}`,
      [demande.commune, cp].filter(Boolean).join(" "),
      [demande.chauffage_actuel && `Chauffage : ${demande.chauffage_actuel}`, demande.surface && `${demande.surface} m²`].filter(Boolean).join(" · "),
      demande.delai_projet && `Délai : ${demande.delai_projet}`,
      aide != null && `Aide MPR estimée : ${aide} € (${profil})`,
      !horsZone && "Léa le rappelle automatiquement.",
    ].filter(Boolean).join("\n");
    await envoyerSms(TWILIO_TO_NUMBER, lignes.slice(0, 600));

    // 5. Rappel par Léa (campagne Chauffage Morbihan)
    if (!horsZone && d) {
      const fiche = { _pac: { demande_id: d.id, prenom: demande.prenom, nom: demande.nom, commune: demande.commune, code_postal: cp, logement: demande.logement, proprietaire: demande.proprietaire, chauffage_actuel: demande.chauffage_actuel, surface: demande.surface, delai_projet: demande.delai_projet, aide_mpr: aide, profil_revenus: profil } };
      await sb("appels_sortants?on_conflict=campagne_id,telephone", {
        method: "POST", prefer: "resolution=merge-duplicates,return=minimal",
        body: JSON.stringify({
          campagne_id: CAMPAGNE_PAC, telephone: tel,
          entreprise: [demande.prenom, demande.nom].filter(Boolean).join(" ") || null,
          metier: "Pompe à chaleur (particulier)", commune: demande.commune,
          statut: "a_appeler", tentatives: 0, prochain_appel_at: null, notifie: false,
          fiche, historique: [], resume: null, updated_at: new Date().toISOString(),
        }),
      });
      try {
        const c = await sb(`campagnes_appels?id=eq.${CAMPAGNE_PAC}&select=*`);
        if (c && c[0]) await avancerCampagne(c[0], process.env.LANCEUR_BASE_URL || baseUrl(req));
      } catch (e) { console.error("pac-demande lancement appel:", e.message); }
    }

    return res.status(200).json({ ok: true, aide, profil, hors_zone: !!horsZone });
  } catch (e) {
    console.error("pac-demande:", e.message);
    return res.status(500).json({ erreur: "Erreur technique, merci de réessayer dans un instant." });
  }
}
