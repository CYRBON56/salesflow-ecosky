// api/pac-import-rge.js (04/12/2026)
// Chauffage Morbihan : met à jour la liste des installateurs de pompes à chaleur RGE du
// Morbihan (table pac_installateurs) depuis l'open data officiel ADEME « Liste des entreprises
// RGE » (domaine « Pompe à chaleur : chauffage », code postal 56, intervenant chez les particuliers).
// Lancé chaque lundi par le cron Vercel. Ne lit et n'écrit que des données publiques ; ne renvoie
// que des compteurs. Les champs gérés à la main (actif, stop, formule, notes…) ne sont jamais écrasés.
import { sb } from "./_appels-lib.js";

const SOURCE = "https://data.ademe.fr/data-fair/api/v1/datasets/liste-des-entreprises-rge-2/lines";

export default async function handler(req, res) {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ ok: false });
  try {
    const qs = 'code_postal:56* AND domaine:"Pompe à chaleur : chauffage"';
    let url = `${SOURCE}?size=500&qs=${encodeURIComponent(qs)}&select=siret,nom_entreprise,telephone,email,site_internet,adresse,code_postal,commune,organisme,nom_qualification,particulier,latitude,longitude`;
    const parSiret = new Map();
    let pages = 0;
    while (url && pages < 20) {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`ADEME ${r.status}`);
      const d = await r.json();
      pages++;
      for (const x of d.results || []) {
        if (x.particulier === false || !x.siret) continue;
        const o = parSiret.get(x.siret) || { ...x, quals: new Set() };
        o.quals.add(`${x.organisme || ""} : ${x.nom_qualification || ""}`.trim());
        parSiret.set(x.siret, o);
      }
      url = d.next && (d.results || []).length ? d.next : null;
    }
    const lignes = [...parSiret.values()].map((o) => ({
      siret: o.siret,
      nom: o.nom_entreprise || "?",
      telephone: o.telephone || null,
      email: o.email ? String(o.email).toLowerCase() : null,
      site_web: o.site_internet || null,
      adresse: o.adresse || null,
      code_postal: o.code_postal || null,
      commune: o.commune || null,
      qualifications: [...o.quals].join(" / ").slice(0, 1000),
      lat: typeof o.latitude === "number" ? o.latitude : null,
      lon: typeof o.longitude === "number" ? o.longitude : null,
      source: "ADEME RGE",
    }));
    for (let i = 0; i < lignes.length; i += 200) {
      await sb("pac_installateurs?on_conflict=siret", {
        method: "POST", prefer: "resolution=merge-duplicates,return=minimal",
        body: JSON.stringify(lignes.slice(i, i + 200)),
      });
    }
    return res.status(200).json({ ok: true, installateurs: lignes.length });
  } catch (e) {
    console.error("pac-import-rge:", e.message);
    return res.status(500).json({ erreur: e.message });
  }
}
