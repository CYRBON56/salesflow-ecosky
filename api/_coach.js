// api/_coach.js — « Coach » de l'espace artisan : concurrents locaux (recherche web par l'IA)
// et prix du clic sur ses mots-clés (planificateur Google). Résultat mis en cache 7 jours.
import { prixMotsCles, compteAds, googleAdsConfigure } from "./_google-ads.js";

const KEY = process.env.ANTHROPIC_API_KEY;

async function concurrents(artisan) {
  if (!KEY) return { liste: [], conseil: null };
  const demande = {
    entreprise: artisan.entreprise, metiers: artisan.metiers, zone: artisan.zone, rayon_km: artisan.rayon_km || 30,
  };
  const system =
    "Tu es le coach commercial d'un artisan du bâtiment. Cherche sur le web ses concurrents directs (mêmes métiers, même secteur) : " +
    "fais des recherches comme « terrassement Plérin », « assainissement Saint-Brieuc », « terrassier Côtes-d'Armor avis ». " +
    "Pour chacun : nom, commune, site web, note Google et nombre d'avis s'ils sont visibles, et ce qu'ils mettent en avant. " +
    "N'invente rien : laisse null ce que tu n'as pas trouvé. N'inclus pas l'artisan lui-même. 5 à 8 concurrents. " +
    "Puis donne 3 conseils concrets pour se démarquer (annonce, avis Google, rapidité, prix…). Français simple, vouvoiement. " +
    'Termine OBLIGATOIREMENT par un JSON entre <json> et </json> : {"concurrents":[{"nom":"","commune":"","site":"","note":4.6,"avis":23,"atouts":""}],"conseils":["",""]}';
  const messages = [{ role: "user", content: JSON.stringify(demande) }];
  let texte = "", j = null;
  for (let tour = 0; tour < 4; tour++) {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 4000, system, messages,
        tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 6 }] }),
    });
    if (!r.ok) { console.error("coach IA:", (await r.text()).slice(0, 400)); return { liste: [], conseils: [] }; }
    j = await r.json();
    texte += (j.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
    if (j.stop_reason !== "pause_turn") break;
    // La recherche web a fait une pause : on relance la suite
    messages.push({ role: "assistant", content: j.content });
  }
  const m = texte.match(/<json>([\s\S]*?)<\/json>/) || texte.match(/(\{[\s\S]*"concurrents"[\s\S]*\})/);
  if (!m) console.error("coach sans JSON:", j?.stop_reason, texte.slice(-400));
  try {
    const o = JSON.parse(m ? m[1] : "{}");
    const liste = (o.concurrents || []).slice(0, 8).map((c) => ({
      nom: String(c.nom || "").slice(0, 80), commune: c.commune ? String(c.commune).slice(0, 60) : null,
      site: /^https?:\/\//.test(c.site || "") ? String(c.site).slice(0, 200) : null,
      note: Number(c.note) > 0 && Number(c.note) <= 5 ? Number(c.note) : null,
      avis: Number.isFinite(Number(c.avis)) && Number(c.avis) > 0 ? Math.round(Number(c.avis)) : null,
      atouts: c.atouts ? String(c.atouts).slice(0, 200) : null,
    })).filter((c) => c.nom);
    return { liste, conseils: (o.conseils || []).slice(0, 4).map((x) => String(x).slice(0, 300)) };
  } catch (e) { console.error("coach JSON:", e.message); return { liste: [], conseils: [] }; }
}

export async function analyseCoach(artisan) {
  const mots = String(artisan.mots_cles_plus || "").split(/[,\n]/).map((t) => t.trim()).filter(Boolean);
  const [conc, prix] = await Promise.all([
    concurrents(artisan),
    (async () => {
      if (!mots.length || !artisan.google_customer_id || !googleAdsConfigure()) return null;
      try { return await prixMotsCles(compteAds(artisan), mots, artisan.zone); }
      catch (e) { console.error("coach prix:", e.message); return null; }
    })(),
  ]);
  return {
    concurrents: conc.liste || [], conseils: conc.conseils || [],
    prix: prix ? { lieu: prix.lieu, idees: prix.idees.slice(0, 25) } : null,
    date: new Date().toISOString(),
  };
}
