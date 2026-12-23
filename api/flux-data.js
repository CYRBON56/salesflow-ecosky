// api/flux-data.js
//
// Lecture du flux générique d'activité (table map_flux) : cartes
// onglet/icone/titre/detail/quand/statut alimentées par les différents
// crons (campagnes email/SMS, candidatures, etc.). Sert la page /flux.html.
//
// Protégé par le mot de passe du dashboard (voir middleware.js, qui liste
// explicitement /api/flux-data parmi les routes API protégées).

import { refuserSansSession } from "./_garde.js";
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;

async function sb(path) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: SUPABASE_SERVICE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_KEY}` },
  });
  if (!r.ok) throw new Error(`Supabase error ${r.status}: ${await r.text()}`);
  return r.json();
}

export default async function handler(req, res) {
  if (refuserSansSession(req, res)) return;
  if (req.method !== 'GET') return res.status(405).send('Method not allowed');
  res.setHeader('Cache-Control', 'no-store');
  try {
    const rows = await sb('map_flux?select=*&order=onglet.asc,quand.desc&limit=500');
    return res.status(200).json({ rows });
  } catch (e) {
    return res.status(500).json({ error: 'Erreur de lecture' });
  }
}
