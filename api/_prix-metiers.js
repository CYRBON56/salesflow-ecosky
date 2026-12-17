// api/_prix-metiers.js — 17/12/2026 : grilles de prix par corps de métier
// Prix indicatifs HT de départ (chaque artisan les ajuste à ses tarifs). [désignation, unité, PU HT, TVA %]
import { PRIX_TP } from "./_prix-tp.js";

export const GRILLES = {
  maconnerie: { nom: "Maçonnerie", lignes: [
    ["Installation de chantier, amenée et repli du matériel", "forfait", 300, 10],
    ["Démolition de mur non porteur, évacuation comprise", "m²", 45, 10],
    ["Création d'ouverture dans mur non porteur", "u", 900, 10],
    ["Ouverture dans mur porteur avec linteau ou IPN (hors étude)", "forfait", 2500, 10],
    ["Étude de structure (bureau d'études) pour mur porteur", "forfait", 600, 20],
    ["Pose de linteau béton", "u", 250, 10],
    ["Fouilles en rigole pour fondations", "ml", 40, 10],
    ["Semelle de fondation filante en béton armé", "ml", 110, 10],
    ["Hérisson + dalle béton armé 12 cm", "m²", 75, 10],
    ["Chape ciment 5 cm", "m²", 30, 10],
    ["Terrasse en béton balayé ou désactivé", "m²", 85, 10],
    ["Mur en parpaing de 20 cm (monté, hors enduit)", "m²", 70, 10],
    ["Chaînage ou poteau en béton armé", "ml", 60, 10],
    ["Mur de clôture en parpaing avec fondation", "ml", 180, 10],
    ["Muret en pierre maçonnée", "m²", 220, 10],
    ["Mur en pierre sèche", "m²", 250, 10],
    ["Pilier de portail en parpaing enduit", "u", 450, 10],
    ["Enduit monocouche de façade", "m²", 40, 10],
    ["Ravalement de façade (nettoyage, reprises, enduit)", "m²", 55, 10],
    ["Rejointoiement de pierres", "m²", 65, 10],
    ["Seuil de porte", "u", 180, 10],
    ["Appui de fenêtre", "u", 150, 10],
    ["Escalier extérieur en béton", "marche", 220, 10],
    ["Extension maçonnée, gros œuvre (hors finitions)", "m²", 1100, 20],
    ["Garage en parpaing, gros œuvre", "m²", 650, 20],
    ["Évacuation des gravats en déchetterie", "m³", 60, 10],
    ["Location d'échafaudage", "semaine", 250, 10],
    ["Main-d'œuvre maçon", "h", 50, 10],
    ["Main-d'œuvre maçon", "jour", 380, 10],
  ] },
  terrassement: { nom: "Terrassement / assainissement", lignes: PRIX_TP },
  paysage: { nom: "Paysage / aménagement extérieur", lignes: [
    ["Installation de chantier", "forfait", 200, 10],
    ["Débroussaillage et nettoyage du terrain", "m²", 3, 10],
    ["Abattage d'arbre (hauteur moyenne)", "u", 450, 10],
    ["Dessouchage", "u", 200, 10],
    ["Taille de haie (2 faces)", "ml", 8, 10],
    ["Création de gazon (préparation + semis)", "m²", 8, 10],
    ["Pose de gazon en rouleau", "m²", 15, 10],
    ["Plantation de haie, plants fournis", "ml", 35, 10],
    ["Terrasse bois (lames + structure)", "m²", 140, 10],
    ["Dallage ou pavage extérieur", "m²", 95, 10],
    ["Allée gravillonnée avec bordures", "m²", 45, 10],
    ["Pose de clôture grillagée rigide", "ml", 60, 10],
    ["Arrosage automatique (par zone)", "u", 650, 10],
    ["Apport de terre végétale", "m³", 40, 10],
    ["Main-d'œuvre jardinier paysagiste", "h", 45, 10],
  ] },
  renovation: { nom: "Rénovation intérieure", lignes: [
    ["Protection et installation de chantier", "forfait", 150, 10],
    ["Dépose et évacuation (cuisine, salle de bain…)", "forfait", 600, 10],
    ["Cloison en plaques de plâtre sur ossature", "m²", 50, 10],
    ["Doublage de mur isolé", "m²", 55, 10],
    ["Faux plafond en plaques de plâtre", "m²", 55, 10],
    ["Peinture murs et plafonds (2 couches)", "m²", 25, 10],
    ["Pose de carrelage au sol", "m²", 50, 10],
    ["Faïence murale", "m²", 55, 10],
    ["Pose de parquet flottant", "m²", 30, 10],
    ["Salle de bain complète (hors fournitures haut de gamme)", "forfait", 7500, 10],
    ["Pose de cuisine (meubles fournis par le client)", "forfait", 1500, 10],
    ["Pose de porte intérieure", "u", 250, 10],
    ["Main-d'œuvre", "h", 45, 10],
  ] },
  menuiserie: { nom: "Menuiserie", lignes: [
    ["Dépose d'ancienne menuiserie", "u", 80, 10],
    ["Fenêtre PVC double vitrage fournie et posée", "u", 650, 10],
    ["Fenêtre aluminium fournie et posée", "u", 900, 10],
    ["Porte-fenêtre fournie et posée", "u", 1100, 10],
    ["Baie coulissante aluminium fournie et posée", "u", 2200, 10],
    ["Porte d'entrée fournie et posée", "u", 1800, 10],
    ["Volet roulant électrique fourni et posé", "u", 600, 10],
    ["Porte de garage sectionnelle fournie et posée", "u", 1600, 10],
    ["Porte intérieure fournie et posée", "u", 350, 10],
    ["Placard sur mesure", "ml", 450, 10],
    ["Main-d'œuvre menuisier", "h", 50, 10],
  ] },
  isolation: { nom: "Isolation", lignes: [
    ["Isolation des combles perdus par soufflage", "m²", 25, 5.5],
    ["Isolation des rampants sous toiture", "m²", 60, 5.5],
    ["Isolation des murs par l'intérieur", "m²", 55, 5.5],
    ["Isolation des murs par l'extérieur (ITE)", "m²", 150, 5.5],
    ["Isolation du plancher bas", "m²", 35, 5.5],
    ["Pose de pare-vapeur", "m²", 8, 5.5],
    ["Ventilation VMC simple flux fournie et posée", "u", 900, 5.5],
    ["Main-d'œuvre", "h", 45, 10],
  ] },
  chauffage: { nom: "Chauffage / plomberie", lignes: [
    ["Pompe à chaleur air/eau fournie et posée", "u", 11000, 5.5],
    ["Pompe à chaleur air/air (climatisation réversible) monosplit", "u", 2200, 10],
    ["Chaudière gaz à condensation fournie et posée", "u", 4500, 5.5],
    ["Poêle à granulés fourni et posé", "u", 4000, 5.5],
    ["Ballon d'eau chaude thermodynamique", "u", 2800, 5.5],
    ["Radiateur fourni et posé", "u", 450, 10],
    ["Plancher chauffant hydraulique", "m²", 65, 10],
    ["Désembouage du circuit de chauffage", "forfait", 450, 10],
    ["Entretien annuel", "forfait", 150, 10],
    ["Main-d'œuvre chauffagiste", "h", 55, 10],
  ] },
  enr: { nom: "Énergies renouvelables", lignes: [
    ["Panneaux photovoltaïques 3 kWc fournis et posés", "forfait", 7500, 10],
    ["Panneaux photovoltaïques 6 kWc fournis et posés", "forfait", 12500, 10],
    ["Batterie de stockage", "u", 5000, 20],
    ["Chauffe-eau solaire individuel", "u", 5500, 5.5],
    ["Borne de recharge véhicule électrique", "u", 1300, 5.5],
    ["Démarches administratives et raccordement", "forfait", 400, 20],
    ["Main-d'œuvre", "h", 55, 10],
  ] },
};

export function grillePourMetier(metier) {
  const m = String(metier || "").toLowerCase();
  if (GRILLES[m]) return m;
  if (/ma[cç]on|gros/.test(m)) return "maconnerie";
  if (/terrass|assain|vrd|tp/.test(m)) return "terrassement";
  if (/paysag|jardin/.test(m)) return "paysage";
  if (/menuis/.test(m)) return "menuiserie";
  if (/isol/.test(m)) return "isolation";
  if (/chauf|plomb|pac/.test(m)) return "chauffage";
  if (/solaire|photo|enr/.test(m)) return "enr";
  return "renovation";
}
