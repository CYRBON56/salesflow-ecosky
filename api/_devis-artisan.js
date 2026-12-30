// api/_devis-artisan.js
// Devis des artisans (espace artisan) : calcul des totaux et fabrication du PDF.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const TVA_OK = [0, 5.5, 10, 20];

export function nettoyerLignes(lignes) {
  return (Array.isArray(lignes) ? lignes : [])
    .map((l) => ({
      designation: String(l.designation || "").trim().slice(0, 600),
      qte: Math.max(0, Number(String(l.qte).replace(",", ".")) || 0),
      unite: String(l.unite || "u").trim().slice(0, 10),
      pu_ht: Math.max(0, Number(String(l.pu_ht).replace(",", ".")) || 0),
      tva: TVA_OK.includes(Number(l.tva)) ? Number(l.tva) : 10,
    }))
    .filter((l) => l.designation && l.qte > 0)
    .slice(0, 40);
}

export function totaux(lignes) {
  let ht = 0, tva = 0;
  for (const l of lignes) {
    const t = Math.round(l.qte * l.pu_ht * 100) / 100;
    ht += t;
    tva += Math.round(t * l.tva) / 100;
  }
  ht = Math.round(ht * 100) / 100;
  tva = Math.round(tva * 100) / 100;
  return { total_ht: ht, total_tva: tva, total_ttc: Math.round((ht + tva) * 100) / 100 };
}

const euro = (n) =>
  (Number(n) || 0).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ | /g, " ") + " €";

// Helvetica (WinAnsi) : on remplace les caractères qu'elle ne sait pas écrire
function propre(t) {
  return String(t ?? "")
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-")
    .replace(/…/g, "...").replace(/[  ]/g, " ").replace(/\r/g, "")
    .replace(/[^\n\x20-\x7e -ÿ€œŒ]/g, "");
}

function couper(texte, font, taille, largeur) {
  const lignes = [];
  for (const para of propre(texte).split("\n")) {
    let cur = "";
    for (const mot of para.split(" ")) {
      const essai = cur ? cur + " " + mot : mot;
      if (font.widthOfTextAtSize(essai, taille) <= largeur) cur = essai;
      else { if (cur) lignes.push(cur); cur = mot; }
    }
    lignes.push(cur);
  }
  return lignes;
}

export async function devisPdf(devis, artisan, contact) {
  const pdf = await PDFDocument.create();
  const f = await pdf.embedFont(StandardFonts.Helvetica);
  const fb = await pdf.embedFont(StandardFonts.HelveticaBold);
  const noir = rgb(0.09, 0.09, 0.1), gris = rgb(0.38, 0.4, 0.43), jaune = rgb(0.95, 0.72, 0.02), clair = rgb(0.95, 0.94, 0.91);
  const W = 595, H = 842, M = 40;
  let page = pdf.addPage([W, H]);
  let y = H - M;

  const txt = (t, x, yy, o = {}) => page.drawText(propre(t), { x, y: yy, size: o.size || 10, font: o.bold ? fb : f, color: o.color || noir });
  const droite = (t, xDroite, yy, o = {}) => {
    const font = o.bold ? fb : f, s = o.size || 10;
    txt(t, xDroite - font.widthOfTextAtSize(propre(t), s), yy, o);
  };
  const nouvellePageSiBesoin = (h) => {
    if (y - h < M + 40) { page = pdf.addPage([W, H]); y = H - M; }
  };

  // En-tête artisan (logo à gauche s'il existe)
  page.drawRectangle({ x: 0, y: H - 8, width: W, height: 8, color: jaune });
  let xT = M;
  // 30/12/2026 : logo rangé dans les fichiers du site (« /vitrine/rms-logo.jpg ») au lieu d'être enregistré dans la fiche
  let logo = String(artisan.logo || "");
  if (/^\/[a-z0-9\/_-]+\.(jpe?g|png)$/.test(logo)) {
    try {
      const r = await fetch(`https://www.skyeco.fr${logo}`, { signal: AbortSignal.timeout(5000) });
      if (r.ok) logo = `data:image/${logo.endsWith("png") ? "png" : "jpeg"};base64,${Buffer.from(await r.arrayBuffer()).toString("base64")}`;
    } catch (e) { /* devis sans logo */ }
  }
  const m = logo.match(/^data:image\/(png|jpeg);base64,(.+)$/);
  if (m) {
    try {
      const img = m[1] === "png" ? await pdf.embedPng(Buffer.from(m[2], "base64")) : await pdf.embedJpg(Buffer.from(m[2], "base64"));
      const d = img.scaleToFit(90, 60);
      page.drawImage(img, { x: M, y: y - d.height + 4, width: d.width, height: d.height });
      xT = M + d.width + 12;
    } catch (e) { /* logo illisible */ }
  }
  txt(artisan.entreprise || "", xT, y - 10, { bold: true, size: 18 });
  let yy = y - 28;
  for (const l of [artisan.adresse, [artisan.telephone, artisan.email].filter(Boolean).join(" - "),
    artisan.siret ? `SIRET ${artisan.siret}` : "", artisan.tva_intra ? `TVA ${artisan.tva_intra}` : ""].filter(Boolean)) {
    txt(l, xT, yy, { size: 9, color: gris }); yy -= 12;
  }
  droite("DEVIS", W - M, y - 10, { bold: true, size: 18 });
  droite(`N° ${devis.numero}`, W - M, y - 28, { size: 10 });
  const date = new Date(devis.created_at || Date.now());
  droite(`Date : ${date.toLocaleDateString("fr-FR")}`, W - M, y - 41, { size: 9, color: gris });
  droite(`Valable ${devis.validite_jours || 30} jours`, W - M, y - 53, { size: 9, color: gris });
  y = Math.min(yy, y - 60) - 14;

  // Client
  page.drawRectangle({ x: W / 2, y: y - 68, width: W / 2 - M, height: 72, color: clair });
  txt("Client", W / 2 + 10, y - 12, { bold: true, size: 10 });
  let yc = y - 26;
  for (const l of [contact?.nom, contact?.adresse, contact?.commune, contact?.telephone, contact?.email].filter(Boolean)) {
    txt(l, W / 2 + 10, yc, { size: 9 }); yc -= 12;
  }
  if (devis.objet) {
    txt("Objet", M, y - 12, { bold: true, size: 10 });
    let yo = y - 26;
    for (const l of couper(devis.objet, f, 9, W / 2 - M - 20).slice(0, 4)) { txt(l, M, yo, { size: 9 }); yo -= 12; }
  }
  y -= 90;

  // Tableau
  const cols = { des: M + 6, qte: 360, pu: 440, tva: 478, tot: W - M - 6 };
  const entete = () => {
    page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 20, color: noir });
    txt("Désignation", cols.des, y, { bold: true, size: 9, color: rgb(1, 1, 1) });
    droite("Qté", cols.qte, y, { bold: true, size: 9, color: rgb(1, 1, 1) });
    droite("PU HT", cols.pu, y, { bold: true, size: 9, color: rgb(1, 1, 1) });
    droite("TVA", cols.tva + 22, y, { bold: true, size: 9, color: rgb(1, 1, 1) });
    droite("Total HT", cols.tot, y, { bold: true, size: 9, color: rgb(1, 1, 1) });
    y -= 22;
  };
  entete();
  for (const l of devis.lignes || []) {
    const des = couper(l.designation, f, 9, cols.qte - 50 - cols.des);
    const h = des.length * 11 + 8;
    if (y - h < M + 40) { page = pdf.addPage([W, H]); y = H - M; entete(); }
    des.forEach((d, i) => txt(d, cols.des, y - i * 11, { size: 9 }));
    droite(`${String(l.qte).replace(".", ",")} ${l.unite || ""}`.trim(), cols.qte, y, { size: 9 });
    droite(euro(l.pu_ht), cols.pu, y, { size: 9 });
    droite(`${String(l.tva).replace(".", ",")} %`, cols.tva + 22, y, { size: 9 });
    droite(euro(l.qte * l.pu_ht), cols.tot, y, { size: 9 });
    y -= h;
    page.drawLine({ start: { x: M, y: y + 12 }, end: { x: W - M, y: y + 12 }, thickness: 0.5, color: rgb(0.85, 0.85, 0.85) });
  }

  // Totaux
  nouvellePageSiBesoin(90);
  y -= 8;
  const ligneTotal = (lib, val, gras) => {
    droite(lib, 470, y, { bold: gras, size: gras ? 11 : 10 });
    droite(euro(val), W - M - 6, y, { bold: gras, size: gras ? 11 : 10 });
    y -= gras ? 18 : 14;
  };
  ligneTotal("Total HT", devis.total_ht);
  ligneTotal("TVA", devis.total_tva);
  ligneTotal("Total TTC", devis.total_ttc, true);
  if (Number(devis.acompte_pct) > 0) {
    ligneTotal(`Acompte à la signature (${String(devis.acompte_pct).replace(".", ",")} %)`, (devis.total_ttc * devis.acompte_pct) / 100);
  }

  // Règlement
  if (artisan.iban || artisan.conditions_paiement) {
    nouvellePageSiBesoin(60);
    y -= 6;
    txt("Règlement", M, y, { bold: true, size: 9 }); y -= 12;
    if (artisan.conditions_paiement) for (const l of couper(artisan.conditions_paiement, f, 8, W - 2 * M)) { txt(l, M, y, { size: 8 }); y -= 10; }
    if (artisan.iban) { txt(`Virement : IBAN ${artisan.iban}${artisan.bic ? "  -  BIC " + artisan.bic : ""}`, M, y, { size: 8 }); y -= 10; }
  }

  // Mentions
  nouvellePageSiBesoin(70);
  y -= 10;
  const mentions = [
    `Devis gratuit, valable ${devis.validite_jours || 30} jours à compter de sa date.`,
    artisan.assurance ? `Assurance décennale : ${artisan.assurance}` : "",
    "Les travaux débuteront après signature du devis" + (Number(devis.acompte_pct) > 0 ? " et réception de l'acompte." : "."),
  ].filter(Boolean);
  for (const m of mentions) for (const l of couper(m, f, 8, W - 2 * M)) { txt(l, M, y, { size: 8, color: gris }); y -= 10; }

  // Signature
  nouvellePageSiBesoin(130);
  y -= 16;
  page.drawRectangle({ x: W / 2, y: y - 100, width: W / 2 - M, height: 104, borderColor: rgb(0.7, 0.7, 0.7), borderWidth: 0.8 });
  txt("Bon pour accord - signature du client", W / 2 + 8, y - 12, { bold: true, size: 9 });
  if (devis.signe_le && devis.signature_png) {
    try {
      const png = await pdf.embedPng(Buffer.from(String(devis.signature_png).split(",")[1] || "", "base64"));
      const dim = png.scaleToFit(W / 2 - M - 20, 52);
      page.drawImage(png, { x: W / 2 + 10, y: y - 72, width: dim.width, height: dim.height });
    } catch (e) { /* signature illisible : le texte suffit */ }
    txt(`Signé électroniquement par ${devis.signature_nom || ""}`, W / 2 + 8, y - 84, { size: 8 });
    txt(`le ${new Date(devis.signe_le).toLocaleString("fr-FR", { timeZone: "Europe/Paris" })}${devis.signe_ip ? " - IP " + devis.signe_ip : ""}`, W / 2 + 8, y - 95, { size: 7, color: gris });
  }

  // Pied de page légal sur chaque page
  const pied = [artisan.entreprise, artisan.forme_juridique, artisan.siret ? `SIRET ${artisan.siret}` : "", artisan.rcs,
    artisan.tva_intra ? `TVA ${artisan.tva_intra}` : "", artisan.adresse].filter(Boolean).join(" - ");
  for (const pg of pdf.getPages()) {
    const lignesPied = couper(pied, f, 7, W - 2 * M).slice(0, 2);
    lignesPied.forEach((l, i) => pg.drawText(l, { x: M, y: 22 - i * 9, size: 7, font: f, color: gris }));
  }

  return Buffer.from(await pdf.save());
}
