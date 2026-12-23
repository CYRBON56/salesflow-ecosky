// api/carrousel.js (25/11/2026) — Skyeco Posts, dans Skyeco Admin.
// Lit la page d'une appli Skyeco et fait écrire par l'IA un carrousel TikTok
// de 5 diapos (accroche, problème, solution, preuve, appel à l'action),
// avec la légende et les hashtags. Les images sont dessinées dans la page
// /carrousel.html. Route protégée par la connexion (middleware.js).
import { refuserSansSession } from "./_garde.js";
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const MODELE = "claude-sonnet-5-5";

export const APPLIS = {
  "mon-assistant-pro": {
    nom: "Skyeco l'Assistant Pro",
    url: "https://www.skyeco.fr/assistant-pro/",
    cta: "7 jours gratuits, sans carte bancaire",
    lien: "skyeco.fr/assistant-pro",
  },
};

const ANGLES = [
  "le temps perdu le soir et le week-end sur la paperasse (devis, factures, mails)",
  "les devis faits à la voix depuis le chantier, envoyés le jour même",
  "les relances de devis et d'impayés qui se font toutes seules",
  "les appels manqués pendant qu'on est sur le chantier (secrétaire téléphonique)",
  "le prix comparé à une secrétaire à mi-temps",
  "le test réel chez RMS EcoSky (devis signés en ligne, certains le jour même)",
  "les réseaux sociaux et les avis Google qu'on n'a jamais le temps de gérer",
];

function texteDePage(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 9000);
}

function urlPermise(u) {
  // Route déjà réservée à la connexion ; on bloque quand même les adresses internes.
  let x; try { x = new URL(u); } catch (e) { return null; }
  if (!/^https?:$/.test(x.protocol)) return null;
  const h = x.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || !h.includes(".")) return null;
  if (/^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.)/.test(h) || h.startsWith("[")) return null;
  return x;
}

export default async function handler(req, res) {
  if (refuserSansSession(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ error: "POST uniquement" });
  const { appli = "", url = "", description = "", angle, deja = [] } = req.body || {};
  if (!ANTHROPIC_API_KEY) return res.status(500).json({ error: "Clé IA absente" });

  let a = APPLIS[appli];
  let page = "";
  let personnalise = false;
  if (!a) {
    // Mode libre : l'adresse d'une page, ou une description de l'activité.
    personnalise = true;
    const desc = String(description || "").trim().slice(0, 1500);
    const x = url ? urlPermise(String(url).trim()) : null;
    if (url && !x) return res.status(400).json({ error: "Adresse invalide (elle doit commencer par https://)." });
    if (!x && desc.length < 15) return res.status(400).json({ error: "Collez l'adresse d'une page, ou décrivez l'activité en une ou deux phrases." });
    let nom = "";
    if (x) {
      try {
        const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 8000);
        const r = await fetch(x.href, { headers: { "User-Agent": "SkyecoCarrousel/1.0" }, signal: ctl.signal });
        clearTimeout(to);
        const html = (await r.text()).slice(0, 400000);
        const t = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        nom = t ? t[1].replace(/\s+/g, " ").trim().split(/\s[|\-–—·]\s/)[0].slice(0, 60) : "";
        page = texteDePage(html);
      } catch (e) {
        if (desc.length < 15) return res.status(502).json({ error: "Page illisible. Ajoutez une description de l'activité." });
      }
    }
    if (desc) page = (desc + " " + page).slice(0, 9000);
    if (page.length < 60) return res.status(400).json({ error: "Pas assez de texte sur cette page. Ajoutez une description de l'activité." });
    a = {
      nom: nom || x?.hostname.replace(/^www\./, "") || "votre entreprise",
      cta: "Contactez-nous",
      lien: x ? (x.hostname.replace(/^www\./, "") + (x.pathname.length > 1 ? x.pathname.replace(/\/$/, "") : "")).slice(0, 40) : "",
    };
  } else {
    try {
      const r = await fetch(a.url, { headers: { "User-Agent": "SkyecoCarrousel/1.0" } });
      page = texteDePage(await r.text());
    } catch (e) {
      return res.status(502).json({ error: "Page de l'appli illisible" });
    }
  }

  const angleChoisi = angle || (personnalise ? "à choisir : un angle différent des accroches déjà utilisées" : ANGLES[Math.floor(Math.random() * ANGLES.length)]);
  const cible = personnalise ? "les clients habituels de cette entreprise" : "des artisans du bâtiment et des patrons de petites entreprises en France";
  const finLien = a.lien ? ` et le lien ${a.lien}` : "";
  const consignes = `Tu écris un carrousel TikTok de 5 diapos, en français, pour présenter « ${a.nom} » à ${cible}.

Angle de ce carrousel : ${angleChoisi}.
${deja.length ? `Accroches déjà utilisées, à ne pas reprendre : ${deja.slice(-10).map((x) => `« ${x} »`).join(", ")}.` : ""}

Contenu de la page ou description (seule source autorisée pour les faits, prix et chiffres) :
"""${page}"""

Règles :
- Diapo 1 : une accroche qui arrête le pouce, 9 mots maximum, qui parle d'une douleur ou d'un désir concret du client. Pas de nom d'entreprise sur cette diapo.
- Diapo 2 : le problème, vécu, concret.
- Diapo 3 : la solution : ce que propose ${a.nom}, en clair.
- Diapo 4 : une preuve ou un chiffre tiré UNIQUEMENT de la source (prix, délai, réalisation…). N'invente rien, aucun témoignage, aucun chiffre client.
- Ne présente JAMAIS comme disponible une fonction que la source marque « bientôt » ou « à venir ».
- Diapo 5 : l'appel à l'action : « ${a.cta} »${finLien}.
- Chaque diapo : un "titre" de 9 mots maximum et un "texte" de 25 mots maximum (peut être vide sur la diapo 1). Vouvoiement. Ton direct, sans jargon marketing ni anglicismes. Pas d'emoji dans les titres ; 1 emoji maximum dans un texte.
- "legende" : la légende TikTok, 2 à 3 phrases${a.lien ? `, qui finit par le lien ${a.lien}` : ""}.
- "hashtags" : 5 à 7 hashtags français pertinents, sans le #.

Réponds UNIQUEMENT avec ce JSON, sans rien autour :
{"slides":[{"titre":"…","texte":"…"},{"titre":"…","texte":"…"},{"titre":"…","texte":"…"},{"titre":"…","texte":"…"},{"titre":"…","texte":"…"}],"legende":"…","hashtags":["…"]}`;

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODELE, max_tokens: 1200, messages: [{ role: "user", content: consignes }] }),
    });
    const j = await r.json();
    if (!r.ok) return res.status(502).json({ error: "IA : " + (j.error && j.error.message || r.status) });
    const brut = (j.content || []).map((c) => c.text || "").join("");
    const m = brut.match(/\{[\s\S]*\}/);
    const data = JSON.parse(m ? m[0] : brut);
    if (!Array.isArray(data.slides) || data.slides.length !== 5) throw new Error("format");
    return res.status(200).json({ appli: a.nom, lien: a.lien, angle: personnalise ? "angle libre" : angleChoisi, libre: personnalise, ...data });
  } catch (e) {
    return res.status(502).json({ error: "Le carrousel n'a pas pu être écrit, réessaie." });
  }
}
