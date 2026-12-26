// api/vitrine-page.js — 26/12/2026 : sert /vitrine.html avec le vrai contenu déjà écrit dans la page.
// Avant, la page était vide pour Google et les IA (titre « Artisan », textes ajoutés ensuite par le navigateur).
// Le modèle reste modeles/vitrine.html ; ses scripts continuent de tout mettre à jour à l'ouverture.
// Informations structurées (schema.org) : idée reprise de « claude-seo » (AgriciDaniel, licence MIT).
//   /vitrine.html?s=slug   → page de l'artisan      /api/vitrine-page?plan=1 → plan de site des vitrines actives
import fs from "node:fs";
import path from "node:path";
import { sb, esc, telInter } from "./_artisan-lib.js";

const BASE = "https://www.skyeco.fr";
const MODELE = fs.readFileSync(path.join(process.cwd(), "modeles", "vitrine.html"), "utf8");
// Métiers et prestations : lus dans le modèle, pour n'avoir qu'une seule liste à tenir à jour
const debut = MODELE.indexOf("var METIERS = {"), fin = MODELE.indexOf("var IMG_OK");
if (debut < 0 || fin < debut) throw new Error("liste des métiers introuvable dans modeles/vitrine.html");
const { METIERS, cleMetier } = new Function(MODELE.slice(debut, fin) + "; return { METIERS: METIERS, cleMetier: cleMetier };")();

const TYPES = { chauffage: "HVACBusiness", renovation: "GeneralContractor", maconnerie: "GeneralContractor" };
const aVille = (v) => (/^Les /.test(v) ? "aux " + v.slice(4) : /^Le /.test(v) ? "au " + v.slice(3) : "à " + v);
const couper = (t, n) => { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length <= n ? t : t.slice(0, n - 1).replace(/\s+\S*$/, "") + "…"; };

export function infosPage(a) {
  const cle = cleMetier((a.metiers || [])[0] || "renovation"), m = METIERS[cle];
  const ville = String(a.zone || "").replace(/\s*\(.*\)\s*$/, "").trim(), tx = a.textes || {}, sans = a.sans || [];
  const services = m.services.filter((s) => !sans.includes(s[0])), rayon = a.rayon_km || 30;
  const url = `${BASE}/vitrine.html?s=${encodeURIComponent(a.slug)}`;
  const tel = a.telephone ? telInter(a.telephone) || String(a.telephone) : "";
  const cp = String(a.adresse || "").match(/\b\d{5}\b/)?.[0] || String(a.zone || "").match(/\b\d{5}\b/)?.[0] || "";
  const titre = `${a.entreprise} – ${m.titre}${ville ? " " + aVille(ville) : ""} – Devis gratuit`;
  const description = couper(`${a.entreprise}, ${m.titre.toLowerCase()}${ville ? ` ${aVille(ville)} et dans un rayon de ${rayon} km` : ""} : ${services.slice(0, 4).map((s) => s[0].toLowerCase()).join(", ")}. Devis gratuit et sans engagement.`, 160);
  // Seulement ce qu'on sait vraiment. Pas de rue (souvent le domicile de l'artisan), pas d'horaires inventés,
  // pas de note : Google refuse les avis recopiés de sa propre fiche dans ce balisage.
  const jsonld = { "@context": "https://schema.org", "@type": TYPES[cle] || "HomeAndConstructionBusiness", "@id": url + "#entreprise", name: a.entreprise, url, description,
    image: `${BASE}/vitrine/${cle}.jpg`, ...(tel ? { telephone: tel } : {}),
    ...(ville ? { address: { "@type": "PostalAddress", addressLocality: ville, ...(cp ? { postalCode: cp } : {}), addressCountry: "FR" }, areaServed: { "@type": "Place", name: `${ville} et ${rayon} km autour` } } : {}),
    ...(a.siret ? { identifier: { "@type": "PropertyValue", propertyID: "SIRET", value: String(a.siret) } } : {}),
    hasOfferCatalog: { "@type": "OfferCatalog", name: "Prestations", itemListElement: services.map((s) => ({ "@type": "Offer", itemOffered: { "@type": "Service", name: s[0], description: s[1] } })) } };
  return { cle, m, ville, tx, services, rayon, url, tel, titre, description, jsonld };
}

export function remplir(html, a, { indexer }) {
  const i = infosPage(a);
  const poser = (avant, apres) => { if (!html.includes(avant)) console.error("vitrine-page, repère absent :", avant); html = html.replace(avant, () => apres); };
  const tete = [`<title>${esc(i.titre)}</title>`, `<meta name="description" content="${esc(i.description)}">`,
    `<meta name="robots" content="${indexer ? "index,follow,max-image-preview:large" : "noindex"}">`, `<link rel="canonical" href="${esc(i.url)}">`,
    `<meta property="og:type" content="website">`, `<meta property="og:locale" content="fr_FR">`, `<meta property="og:title" content="${esc(i.titre)}">`,
    `<meta property="og:description" content="${esc(i.description)}">`, `<meta property="og:url" content="${esc(i.url)}">`, `<meta property="og:image" content="${BASE}/vitrine/${i.cle}.jpg">`,
    ...(indexer ? [`<script type="application/ld+json">${JSON.stringify(i.jsonld).replace(/</g, "\\u003c")}</script>`] : [])];
  poser("<title>Artisan</title>", tete.join("\n"));
  poser('id="nom">…<', `id="nom">${esc(a.entreprise)}<`);
  poser('<h1 id="titre">…</h1>', `<h1 id="titre">${esc(i.tx.titre || i.m.titre + (i.ville ? " " + aVille(i.ville) + " et alentours" : ""))}</h1>`);
  poser('<p id="sousTitre"></p>', `<p id="sousTitre">${esc(i.tx.sous_titre || i.m.accroche + ". Un artisan de confiance près de chez vous.")}</p>`);
  if (i.tx.presentation) poser('<p class="intro hidden" id="presentation"></p>', `<p class="intro" id="presentation">${esc(i.tx.presentation)}</p>`);
  poser('id="services"></div>', `id="services">${i.services.map((s) => `<div class="service"><div><b>${esc(s[0])}</b><span>${esc(s[1])}</span></div></div>`).join("")}</div>`);
  if (i.ville) poser('<p id="faqZone">Nous intervenons localement, autour de notre secteur.</p>', `<p id="faqZone">Nous intervenons ${esc(aVille(i.ville))} et dans un rayon d'environ ${i.rayon} km autour.</p>`);
  if (a.telephone) poser('<a class="btn b2 hidden" id="btnTel" href="#">', `<a class="btn b2" id="btnTel" href="tel:${esc(String(a.telephone).replace(/[^0-9+]/g, ""))}">`);
  poser('<footer id="pied"></footer>', `<footer id="pied">${esc(a.entreprise)}${a.siret ? " · SIRET " + esc(a.siret) : ""} · Site réalisé avec Skyeco</footer>`);
  return html;
}

const brut = () => MODELE.replace("<title>Artisan</title>", '<title>Artisan</title>\n<meta name="robots" content="noindex">');
const delai = (p, ms) => Promise.race([p, new Promise((_, non) => setTimeout(() => non(new Error("délai dépassé")), ms))]);

export default async function handler(req, res) {
  const q = req.query || {};
  if (q.plan) {
    try {
      const l = await sb("artisans_clients?actif=eq.true&archive_le=is.null&select=slug&order=slug&limit=5000") || [];
      res.setHeader("Content-Type", "application/xml; charset=utf-8"); res.setHeader("Cache-Control", "public, s-maxage=3600");
      return res.status(200).send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${l.map((a) => `  <url><loc>${BASE}/vitrine.html?s=${encodeURIComponent(a.slug)}</loc></url>`).join("\n")}\n</urlset>\n`);
    } catch (x) { console.error("vitrine-page plan:", x.message); return res.status(503).send("Indisponible"); }
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8"); res.setHeader("Cache-Control", "no-store");
  const slug = String(q.s || "").trim().toLowerCase();
  if (!/^[a-z0-9-]{2,60}$/.test(slug)) return res.status(200).send(brut()); // démonstration
  try {
    const [a] = await delai(sb(`artisans_clients?slug=eq.${encodeURIComponent(slug)}&select=slug,entreprise,telephone,zone,adresse,metiers,actif,archive_le,invitation_token,siret,rayon_km,textes:vitrine->textes,sans:vitrine->sans`), 4000) || [];
    if (!a || (!a.actif && (!q.t || q.t !== a.invitation_token))) return res.status(404).send(brut());
    const indexer = !!a.actif && !a.archive_le;
    const html = remplir(MODELE, a, { indexer });
    if (indexer && !q.t) res.setHeader("Cache-Control", "public, max-age=0, s-maxage=300, stale-while-revalidate=600");
    return res.status(200).send(html);
  } catch (x) { // jamais de page en panne : le modèle se remplit alors comme avant, dans le navigateur
    console.error("vitrine-page:", x.message);
    return res.status(200).send(MODELE);
  }
}
