// api/_visibilite.js — 26/12/2026 : note de visibilité sur 100 pour l'audit gratuit (fiche Google + site internet).
// Contrôles automatiques, sans appel à l'IA : ne coûte rien par audit.
// Règle : ce qu'on n'a pas pu lire n'est jamais compté contre l'artisan (la note porte sur ce qui a été mesuré).
// Démarche inspirée de « claude-seo » (AgriciDaniel, licence MIT).
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

const simple = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const PAS_UN_SITE = /(^|\.)(facebook|fb|instagram|linkedin|tiktok|youtube|pagesjaunes|google|goo|travaux|habitatpresto|linktr)\.[a-z.]+$/i;

export function ipInterne(ip) {
  if (net.isIPv4(ip)) { const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19)); }
  return !/^[23]/i.test(ip) || /^(2002|2001:0?0?0?0?:|64:ff9b)/i.test(ip); // IPv6 : adresses publiques uniquement
}
// L'adresse vérifiée est celle utilisée pour la connexion
const chercheIp = (hote, opt, cb) => dns.lookup(hote, { ...opt, all: true }, (e, l) => {
  if (e) return cb(e);
  if (!l.length || l.some((x) => ipInterne(x.address))) return cb(new Error("adresse interne refusée"));
  return opt.all ? cb(null, l) : cb(null, l[0].address, l[0].family);
});
function requete(url, ms) {
  return new Promise((ok, non) => {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol) || u.port || u.username || net.isIP(u.hostname.replace(/[[\]]/g, ""))) return non(new Error("adresse refusée"));
    const r = (u.protocol === "https:" ? https : http).get(u, { lookup: chercheIp, headers: { "User-Agent": "Mozilla/5.0 (compatible; SkyecoAudit/1.0; +https://www.skyeco.fr)", Accept: "text/html", "Accept-Encoding": "identity", "Accept-Language": "fr" } }, (rep) => {
      if (rep.statusCode >= 300 && rep.statusCode < 400 && rep.headers.location) { rep.resume(); clearTimeout(t); return ok({ suite: new URL(rep.headers.location, u).href }); }
      if (rep.statusCode !== 200 || !/html/i.test(rep.headers["content-type"] || "")) { rep.destroy(); clearTimeout(t); return non(new Error("réponse " + rep.statusCode)); }
      const m = []; let n = 0; const finir = () => { clearTimeout(t); ok({ url: u.href, html: Buffer.concat(m).toString("utf8") }); };
      rep.on("data", (d) => { m.push(d); n += d.length; if (n > 800000) { finir(); rep.destroy(); } });
      rep.on("end", finir); rep.on("error", (e) => { clearTimeout(t); non(e); });
    });
    const t = setTimeout(() => r.destroy(new Error("trop long")), ms);
    r.on("error", (e) => { clearTimeout(t); non(e); });
  });
}
export async function lirePage(url) {
  const fin = Date.now() + 8000; let u = url;
  for (let i = 0; i < 5; i++) { const r = await requete(u, Math.max(500, fin - Date.now())); if (!r.suite) return r; u = r.suite; }
  throw new Error("trop de redirections");
}

// Lecture d'une page : fonction pure, testée à part
export function analyserPage({ url, html }, { ville, metierNom }) {
  const balises = html.match(/<(?:meta|link)\b[^>]*>/gi) || [];
  const meta = (nom) => { const b = balises.find((x) => new RegExp(`name\\s*=\\s*["']?${nom}["'\\s>]`, "i").test(x)); return b ? (b.match(/content\s*=\s*"([^"]*)"/i) || b.match(/content\s*=\s*'([^']*)'/i) || [])[1] || "" : ""; };
  const entites = (t) => t.replace(/&#(\d+);/g, (_, n) => (n < 1114112 ? String.fromCodePoint(n) : " ")).replace(/&([eaiouc])(?:acute|grave|circ|cedil|uml);/gi, "$1").replace(/&nbsp;/g, " ");
  const titre = entites((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "");
  const texte = entites(html.replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " "));
  const v = simple(ville), racine = simple(metierNom).split(" ")[0].slice(0, 6), t = simple(titre), x = simple(texte);
  return { vide: x.length < 200, // page remplie par le navigateur : son texte ne peut pas être jugé
    https: /^https:/i.test(url), titre: !!((v && t.includes(v)) || (racine && t.includes(racine))), description: entites(meta("description")).trim().length >= 50,
    mobile: /width/i.test(meta("viewport")), telephone: /href\s*=\s*["']?tel:/i.test(html) || /(?:\+33|0)\s?[1-9](?:[\s.-]?\d{2}){4}/.test(texte), ville: !!v && x.includes(v),
    structure: /application\/ld\+json/i.test(html) && /"@type"\s*:\s*(?:\[[^\]]*)?"(?:[A-Za-z]*(?:Business|Contractor|Organization)|Plumber|Electrician)"/.test(html) };
}

// avis : réponse de Google (null = pas répondu) · page : lecture du site (null = pas pu lire)
export function noter({ avis, site, page }) {
  if (!avis) return null;
  if (!avis.trouve) return { note: null, titre: "Nous n'avons pas retrouvé votre fiche Google", texte: "Nous l'avons cherchée avec le nom officiel de votre entreprise et votre ville. Si elle existe sous un autre nom, dites-le nous : nous referons la note avec vous.",
    priorites: [["Créer ou retrouver votre fiche Google", "C'est gratuit, et c'est souvent la première chose que voit un client qui vous cherche."], ["Avoir une page à votre nom", "Nous vous préparons un site Skyeco avec votre métier, votre ville et vos prestations."], ["Demander vos premiers avis", "Commencez par vos derniers clients satisfaits."]] };
  const L = []; // [points obtenus, points possibles, ce qu'il faut corriger, pourquoi]
  const nb = avis.nb || 0, n = Number(avis.note) || 0;
  L.push([20, 20]);
  L.push([nb >= 30 ? 20 : nb >= 10 ? 14 : nb >= 5 ? 8 : nb ? 4 : 0, 20, "Récolter plus d'avis Google", nb ? `Vous en avez ${nb}. Envoyez le lien de votre fiche à chaque fin de chantier.` : "Vous n'en avez pas encore. Demandez-en à vos derniers clients."]);
  if (nb) L.push([n >= 4.5 ? 10 : n >= 4 ? 7 : n >= 3.5 ? 3 : 0, 10, "Répondre à tous vos avis", `Votre note est de ${String(avis.note).replace(".", ",")}/5. Une réponse calme aux moins bons rassure les clients.`]);
  L.push([site ? 10 : 0, site ? 10 : 50, "Relier un site internet à votre fiche Google", "Votre fiche n'affiche pas de site à vous. Nous vous préparons un site Skyeco avec votre métier, votre ville et vos prestations."]);
  if (site && page) {
    L.push([page.https ? 5 : 0, 5, "Sécuriser votre site", "Il ne s'ouvre pas en https : certains navigateurs affichent « non sécurisé »."],
      [page.titre ? 8 : 0, 8, "Mettre votre métier et votre ville dans le titre du site", "C'est la ligne bleue que les gens voient sur Google."],
      [page.description ? 5 : 0, 5, "Ajouter une description à votre site", "C'est le petit texte sous le titre, qui donne envie de cliquer."],
      [page.mobile ? 5 : 0, 5, "Adapter votre site au téléphone", "Beaucoup de clients vous cherchent depuis leur mobile."],
      [page.structure ? 8 : 0, 8, "Ajouter votre carte d'identité pour Google et les IA", "Métier, ville et téléphone écrits dans un format que Google et les assistants comme ChatGPT lisent facilement."]);
    if (!page.vide) L.push([page.telephone ? 5 : 0, 5, "Afficher votre téléphone sur l'accueil", "Un client pressé doit pouvoir vous appeler tout de suite."],
      [page.ville ? 4 : 0, 4, "Écrire votre ville sur l'accueil", "Google doit savoir où vous travaillez."]);
  }
  const obtenu = L.reduce((s, x) => s + x[0], 0), possible = L.reduce((s, x) => s + x[1], 0), note = Math.round((obtenu / possible) * 100);
  const priorites = L.filter((x) => x[0] < x[1] && x[2]).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0])).slice(0, 3).map((x) => [x[2], x[3]]);
  return { note, titre: note >= 75 ? "Bonne visibilité" : note >= 45 ? "Visibilité à améliorer" : "Visibilité faible",
    texte: "Note calculée par Skyeco sur votre fiche Google" + (site && page ? " et la page d'accueil de votre site." : site ? ". Votre site n'a pas pu être lu : il n'est pas compté contre vous." : "."), priorites };
}

export async function visibilite({ avis, ville, metierNom }) {
  let site = null, page = null;
  if (avis?.trouve && avis.site) { try { if (!PAS_UN_SITE.test(new URL(avis.site).hostname)) site = avis.site; } catch { /* adresse illisible */ } }
  if (site) page = await lirePage(site).then((p) => analyserPage(p, { ville, metierNom })).catch((x) => { console.error("audit site:", x.message); return null; });
  return noter({ avis, site, page });
}
