// api/artisan-espace.js
// Espace artisan : connexion par code, contacts, solde, réglages, SMS, compte rendu IA.
import { sb, artisanParIdentifiants, soldeDepuis, telInter, envoyerMail, esc, EMAIL_RMS } from "./_artisan-lib.js";
import { sendSms } from "./_sms.js";
import { googleAdsConfigure, ajouterNegatifs } from "./_google-ads.js";

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const STATUTS = ["nouveau", "appelé", "rdv", "devis envoyé", "signé", "perdu"];
const REGLAGES = ["metiers", "zone", "rayon_km", "budget_jour", "horaires", "mots_cles_plus", "mots_cles_moins"];

async function compteRendu(artisan, contacts, solde) {
  const derniers = contacts.slice(0, 40).map((c) => ({
    date: c.created_at?.slice(0, 10), travaux: c.travaux, commune: c.commune, statut: c.statut,
  }));
  const base = {
    entreprise: artisan.entreprise, metiers: artisan.metiers, zone: artisan.zone,
    budget_jour: artisan.budget_jour, solde, nb_contacts: contacts.length, contacts: derniers,
  };
  if (!ANTHROPIC_API_KEY) return null;
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: "claude-haiku-5-5",
      max_tokens: 600,
      system:
        "Tu fais le compte rendu de la publicité d'un artisan du bâtiment, en français simple, tutoiement interdit, 6 à 10 lignes. " +
        "Donne : contacts reçus, coût moyen par contact (dépensé / contacts), combien sont devenus RDV/devis/signés, " +
        "et 2 conseils concrets (rappeler plus vite, relancer les devis, élargir ou réduire la zone, budget). " +
        "N'invente aucun chiffre : utilise seulement ceux fournis. Pas de titres markdown.",
      messages: [{ role: "user", content: JSON.stringify(base) }],
    }),
  });
  if (!r.ok) { console.error("IA compte rendu:", await r.text()); return null; }
  const j = await r.json();
  return (j.content || []).map((x) => x.text || "").join("").trim();
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  const b = req.body || {};
  try {
    const artisan = await artisanParIdentifiants(b.slug, b.code);
    if (!artisan) return res.status(401).json({ ok: false, erreur: "Identifiant ou code incorrect" });
    const id = artisan.id;

    const charger = async () => {
      const depuis = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
      const [contacts, mouvements, stats] = await Promise.all([
        sb(`artisan_contacts?artisan_id=eq.${id}&order=created_at.desc&limit=500&select=*`),
        sb(`artisan_mouvements?artisan_id=eq.${id}&order=created_at.desc&select=*`),
        sb(`artisan_stats_ads?artisan_id=eq.${id}&jour=gte.${depuis}&select=*`),
      ]);
      const pub = (stats || []).reduce((t, s) => ({
        impressions: t.impressions + (s.impressions || 0), clics: t.clics + (s.clics || 0),
        appels: t.appels + (s.appels || 0), cout: t.cout + Number(s.cout || 0),
      }), { impressions: 0, clics: 0, appels: 0, cout: 0 });
      return { contacts: contacts || [], mouvements: mouvements || [], pub };
    };

    if (b.action === "statut") {
      if (!STATUTS.includes(b.statut)) return res.status(400).json({ ok: false });
      await sb(`artisan_contacts?id=eq.${encodeURIComponent(b.contact_id)}&artisan_id=eq.${id}`, {
        method: "PATCH", body: JSON.stringify({ statut: b.statut }), prefer: "return=minimal",
      });
      return res.json({ ok: true });
    }

    if (b.action === "sms") {
      const texte = String(b.texte || "").trim().slice(0, 600);
      const rows = await sb(`artisan_contacts?id=eq.${encodeURIComponent(b.contact_id)}&artisan_id=eq.${id}&select=telephone`);
      if (!texte || !rows?.[0]?.telephone) return res.status(400).json({ ok: false, erreur: "SMS impossible" });
      const ok = await sendSms(telInter(rows[0].telephone), `${texte}\n— ${artisan.entreprise}`);
      return res.json({ ok });
    }

    if (b.action === "reglages") {
      const maj = {};
      for (const k of REGLAGES) if (k in (b.reglages || {})) maj[k] = b.reglages[k];
      if (maj.metiers && !Array.isArray(maj.metiers)) maj.metiers = String(maj.metiers).split(",").map((s) => s.trim()).filter(Boolean);
      await sb(`artisans_clients?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(maj), prefer: "return=minimal" });
      // Mots-clés exclus : appliqués tout de suite dans Google Ads si le compte est relié
      let appliques = 0;
      if (maj.mots_cles_moins && artisan.google_customer_id && googleAdsConfigure()) {
        try { appliques = await ajouterNegatifs(artisan.google_customer_id, String(maj.mots_cles_moins).split(/[,\n]/)); }
        catch (e) { console.error("négatifs Google Ads:", e.message); }
      }
      maj._negatifs_appliques_google = appliques;
      // RMS est prévenu pour appliquer les changements dans les campagnes
      await envoyerMail({
        to: EMAIL_RMS,
        subject: `Réglages modifiés : ${artisan.entreprise}`,
        html: `<p><b>${esc(artisan.entreprise)}</b> a modifié ses réglages :</p><pre style="font-size:14px">${esc(JSON.stringify(maj, null, 2))}</pre>`,
      });
      return res.json({ ok: true });
    }

    if (b.action === "approvisionner") {
      await envoyerMail({
        to: EMAIL_RMS,
        subject: `Approvisionnement demandé : ${artisan.entreprise}`,
        html: `<p><b>${esc(artisan.entreprise)}</b> a cliqué sur « Approvisionner » (${esc(b.montant || "montant libre")} €).</p>`,
      });
      return res.json({ ok: true, lien: artisan.lien_paiement || null });
    }

    const { contacts, mouvements, pub } = await charger();
    const solde = soldeDepuis(mouvements);

    if (b.action === "compte_rendu") {
      const texte = await compteRendu(artisan, contacts, { ...solde, pub_30_jours: pub });
      return res.json({ ok: true, texte: texte || "Compte rendu indisponible pour le moment." });
    }

    const { code_acces, ...infos } = artisan;
    return res.json({ ok: true, artisan: infos, contacts, mouvements, solde, pub, statuts: STATUTS });
  } catch (e) {
    console.error("artisan-espace:", e);
    return res.status(500).json({ ok: false, erreur: "Erreur serveur" });
  }
}
