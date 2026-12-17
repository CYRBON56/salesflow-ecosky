// api/_avis-google.js — 17/12/2026 : note Google (Places API New) d'un artisan
// Champs demandés : id, nom, adresse, note, nombre d'avis, lien Maps (palier Enterprise, 1 000 gratuits / mois).
const KEY = process.env.GOOGLE_PLACES_KEY;

const sansAccents = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const MOTS_VIDES = new Set(["sarl", "sas", "sasu", "eurl", "ei", "et", "de", "du", "des", "la", "le", "les", "l", "d", "entreprise", "ets", "societe"]);
const mots = (s) => sansAccents(s).split(/[^a-z0-9]+/).filter((m) => m.length > 2 && !MOTS_VIDES.has(m));

export async function chercherAvisGoogle({ entreprise, ville }) {
  if (!KEY) throw new Error("GOOGLE_PLACES_KEY manquante");
  const r = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": KEY,
      "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.rating,places.userRatingCount,places.googleMapsUri,places.reviews,places.websiteUri" },
    body: JSON.stringify({ textQuery: `${entreprise} ${ville || ""}`.trim(), languageCode: "fr", regionCode: "FR", pageSize: 3 }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error("Places : " + (j.error?.message || r.status));
  const cherche = mots(entreprise);
  const v = sansAccents(ville);
  for (const p of j.places || []) {
    const nom = p.displayName?.text || "";
    const communs = mots(nom).filter((m) => cherche.includes(m));
    const memeVille = !v || sansAccents(p.formattedAddress).includes(v.split(/[- ]/)[0]);
    if (communs.length >= Math.max(Math.ceil(cherche.length / 2), Math.min(2, cherche.length)) && memeVille) {
      return { trouve: true, place_id: p.id, nom, adresse: p.formattedAddress || "", note: p.rating ?? null, nb: p.userRatingCount ?? 0, url: p.googleMapsUri || "", site: /^https?:\/\//.test(p.websiteUri || "") ? String(p.websiteUri).slice(0, 200) : "", maj: new Date().toISOString(),
        // 17/12/2026 : 3 extraits d'avis (4 ou 5 étoiles) pour la vitrine, avec le nom de l'auteur (exigé par Google)
        extraits: (p.reviews || []).filter((x) => (x.rating || 0) >= 4 && (x.text?.text || x.originalText?.text))
          .slice(0, 3).map((x) => ({ auteur: String(x.authorAttribution?.displayName || "Client").slice(0, 60), note: x.rating,
            texte: String(x.text?.text || x.originalText?.text).replace(/\s+/g, " ").slice(0, 240), quand: String(x.relativePublishTimeDescription || "").slice(0, 40) })) };
    }
  }
  return { trouve: false, maj: new Date().toISOString() };
}
