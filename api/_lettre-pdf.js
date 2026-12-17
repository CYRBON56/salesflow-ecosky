// api/_lettre-pdf.js — met en page une lettre Skyeco IA en PDF (A4) pour la
// Lettre Recommandée en Ligne. L'adresse du destinataire est imprimée par La Poste
// sur une feuille porte-adresse séparée (address_sheet_flag = true), donc le PDF
// n'a pas besoin de réserver la fenêtre d'adresse.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

// Helvetica (WinAnsi) : on remplace ce qu'elle ne sait pas écrire
function propre(t) {
  return String(t ?? "")
    .replace(/[‘’]/g, "'").replace(/[“”«»]/g, '"').replace(/[–—]/g, "-")
    .replace(/…/g, "...").replace(/[\u00a0\u202f]/g, " ").replace(/\r/g, "")
    .replace(/[^\n\x20-\x7e\u00a0-\u00ffœŒ€]/g, "");
}

function couper(texte, police, taille, largeur) {
  const lignes = [];
  for (const para of propre(texte).split("\n")) {
    if (!para.trim()) { lignes.push(""); continue; }
    let ligne = "";
    for (const mot of para.split(/\s+/)) {
      const essai = ligne ? `${ligne} ${mot}` : mot;
      if (police.widthOfTextAtSize(essai, taille) <= largeur) ligne = essai;
      else { if (ligne) lignes.push(ligne); ligne = mot; }
    }
    lignes.push(ligne);
  }
  return lignes;
}

export async function lettreEnPdf({ expediteur, destinataire, objet, corps, lieu = "", date = new Date() }) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(propre(objet || "Courrier"));
  const f = await pdf.embedFont(StandardFonts.Helvetica);
  const fb = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 62, L = W - 2 * M, T = 11, I = 15;
  let page = pdf.addPage([W, H]);
  let y = H - M;

  const ecrire = (txt, { gras = false, taille = T, x = M, largeur = L } = {}) => {
    for (const l of couper(txt, gras ? fb : f, taille, largeur)) {
      if (y < M + I) { page = pdf.addPage([W, H]); y = H - M; }
      page.drawText(l, { x, y, size: taille, font: gras ? fb : f, color: rgb(0, 0, 0) });
      y -= I;
    }
  };

  // Expéditeur (haut gauche)
  ecrire(expediteur?.nom || "", { gras: true });
  ecrire(expediteur?.adresse || "");
  y -= I;
  // Destinataire (à droite, rappel dans le corps de la lettre)
  const xd = M + L * 0.52;
  ecrire(destinataire?.nom || "", { gras: true, x: xd, largeur: L * 0.48 });
  ecrire(destinataire?.adresse || "", { x: xd, largeur: L * 0.48 });
  y -= I;
  // La lettre générée par Skyeco IA contient déjà lieu/date, mention et objet :
  // on ne les ajoute que s'ils manquent.
  if (!/objet\s*:/i.test(corps || "")) {
    const d = date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });
    ecrire(`${lieu ? lieu + ", le " : "Le "}${d}`, { x: xd, largeur: L * 0.48 });
    y -= I;
    ecrire("Lettre recommandée avec avis de réception", { gras: true });
    if (objet) ecrire(`Objet : ${objet}`, { gras: true });
    y -= I;
  }
  ecrire(corps || "");

  return Buffer.from(await pdf.save()).toString("base64");
}
