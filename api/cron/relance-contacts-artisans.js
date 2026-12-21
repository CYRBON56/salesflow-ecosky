// api/cron/relance-contacts-artisans.js (21/12/2026) — chaque jour (lundi-samedi, 10 h 41 UTC)
// Relance par SMS les prospects des artisans clients restés « nouveau » ou « injoignable »
// 3 jours après leur demande (voir _relance-artisan.js). Fenêtre 3 à 7 jours : un contact
// plus ancien n'est jamais relancé (pas de rattrapage massif de vieux contacts).
// Comptes de démo / test exclus. Récapitulatif unique par mail à RMS.
import { sb, envoyerMail, esc, EMAIL_RMS } from "../_artisan-lib.js";
import { smsRelance, STATUTS_A_RELANCER } from "../_relance-artisan.js";

const JOUR = 86400000;

export default async function handler(req, res) {
  if (process.env.CRON_SECRET && req.headers["authorization"] !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ ok: false });
  }
  const essai = req.query.essai === "1"; // ?essai=1 : liste sans rien envoyer
  const avant = new Date(Date.now() - 3 * JOUR).toISOString();
  const apres = new Date(Date.now() - 7 * JOUR).toISOString();

  const artisans = ((await sb("artisans_clients?actif=eq.true&select=id,slug,entreprise,telephone,email")) || [])
    .filter((a) => a.slug && a.slug !== "demo" && !a.slug.includes("test"));
  const faits = [];
  for (const a of artisans) {
    const contacts = await sb(
      `artisan_contacts?artisan_id=eq.${a.id}&statut=in.(${STATUTS_A_RELANCER.join(",")})` +
      `&relance_envoyee_at=is.null&telephone=not.is.null&created_at=lte.${avant}&created_at=gte.${apres}` +
      `&select=id,nom,telephone,jeton,created_at&order=created_at.asc&limit=50`
    ) || [];
    for (const c of contacts) {
      if (String(c.telephone).replace(/\D/g, "").length < 9) continue;
      const ok = essai ? null : await smsRelance(a, c).catch((e) => { console.error("relance:", e.message); return false; });
      faits.push({ artisan: a.entreprise, contact: c.nom, ok });
    }
  }
  if (faits.length && !essai) {
    await envoyerMail({
      to: EMAIL_RMS,
      subject: `Relances 3 jours prospects artisans : ${faits.length}`,
      html: `<p>SMS « projet toujours d'actualité ? » envoyés :</p><p>${faits
        .map((f) => `${esc(f.artisan)} → ${esc(f.contact)}${f.ok ? "" : " (non envoyé)"}`).join("<br>")}</p>`,
    }).catch(() => null);
  }
  return res.json({ ok: true, essai, faits });
}
