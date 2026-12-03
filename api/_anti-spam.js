// api/_anti-spam.js — 03/12/2026
// Écarte les fausses demandes (démarchage SEO / netlinking / « guest post »,
// faux numéros) avant qu'elles n'arrivent dans SalesFlow et ne déclenchent un SMS.
const MOTS = [
  "guest post", "article sponsorisé", "article sponsorise", "backlink", "netlinking", "link building",
  "qui s'occupe du blog", "idée pour le blog", "idee pour le blog", "votre blog", "your blog",
  "seo services", "référencement garanti", "first page of google", "première page de google",
  "collaboration éditoriale", "partenariat éditorial", "sponsored post", "write for you",
];
const DOMAINES = ["growganic.io"];

export function estSpam({ telephone, email, notes, message, nom } = {}) {
  const tel = String(telephone || "").replace(/\D/g, "");
  if (/^1\d{3}555\d{4}$/.test(tel) || /^\d{3}555\d{4}$/.test(tel)) return "faux numéro (555)";
  const mail = String(email || "").toLowerCase();
  if (DOMAINES.some((d) => mail.endsWith("@" + d) || mail.endsWith("." + d))) return "domaine bloqué";
  const texte = `${notes || ""} ${message || ""} ${nom || ""}`.toLowerCase();
  const mot = MOTS.find((m) => texte.includes(m));
  if (mot) return `démarchage (« ${mot} »)`;
  if (/\.vercel\.app/.test(texte)) return "mentionne une adresse technique vercel.app";
  return null;
}

// Adresses mises sur liste noire à la main (table prospection_stop)
export async function emailBloque(email, SUPABASE_URL, KEY) {
  if (!email || !SUPABASE_URL || !KEY) return false;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/prospection_stop?email=eq.${encodeURIComponent(String(email).toLowerCase())}&select=email`, {
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
    });
    const j = r.ok ? await r.json() : [];
    return Array.isArray(j) && j.length > 0;
  } catch { return false; }
}
