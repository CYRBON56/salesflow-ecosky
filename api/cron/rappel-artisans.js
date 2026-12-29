// api/cron/rappel-artisans.js (23/12/2026) — lundi-samedi, 7 h 15 UTC (8 h 15 à Paris en hiver)
// Rappelle à chaque artisan client les contacts qu'il n'a pas encore appelés (voir _rappel-artisan.js).
// ?essai=1 : montre le nombre de contacts sans rien envoyer.
import { sb } from "../_artisan-lib.js";
import { jourParis } from "../_suivi-appels.js";
import { aRappeler, rappelerArtisan } from "../_rappel-artisan.js";

const FERIES = ["01/01", "01/05", "08/05", "14/07", "15/08", "01/11", "11/11", "25/12"];

export default async function handler(req, res) {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ ok: false });
  const essai = req.query.essai === "1";
  const jm = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit" }).format(new Date());
  if (FERIES.includes(jm) && !essai) return res.json({ ok: true, rien: "jour férié" });

  const artisans = ((await sb("artisans_clients?actif=eq.true&archive_le=is.null&select=id,slug,entreprise,telephone,email,rayon_km")) || [])
    .filter((a) => a.slug && a.slug !== "demo" && !a.slug.includes("test"));
  const faits = [];
  for (const a of artisans) {
    try {
      const contacts = await sb(`artisan_contacts?artisan_id=eq.${a.id}&or=(statut.eq.nouveau,rappel_prevu_le.lte.${jourParis()})&select=rappel_prevu_le,id,nom,telephone,commune,travaux,message,statut,distance_km,created_at,qualif_delai,relance_reponse,rappel_artisan_le,rappel_artisan_nb&limit=200`) || [];
      const liste = aRappeler(contacts, a);
      if (!liste.length) continue;
      faits.push({ artisan: a.slug, contacts: liste.length, par: essai ? null : await rappelerArtisan(a, liste) });
    } catch (e) { console.error("rappel-artisans", a.slug, e.message); }
  }
  return res.json({ ok: true, essai, faits });
}
