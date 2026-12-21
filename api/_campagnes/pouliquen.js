// Campagne Google Ads de POULIQUEN TP (terrassier à Plérin, 22) — sans « vidange ».
// Les annonces renvoient vers la page vitrine de l'artisan sur skyeco.fr.
const URL = (t) => `https://www.skyeco.fr/pouliquen-tp.html?t=${t}&utm_source=google`;
const COMMUNS_T = ["Devis Gratuit Sans Engagement", "Artisan Local près de Plérin", "Rappel Rapide par l'Artisan", "Demande de Devis en 2 min", "Intervention à 30 km"];
const COMMUNS_D = [
  "Décrivez vos travaux en 2 minutes : un artisan local vous rappelle rapidement.",
  "Devis gratuit et sans engagement, pour Plérin et les communes à 30 km autour.",
];

export default {
  nom: "Pouliquen TP – Recherche Plérin 30 km",
  metiers: ["terrassement", "assainissement"], // 21/12/2026 : ajoute les exclusions « bonnes intentions » du métier
  budgetJour: 10,
  cpcMax: 3,
  lat: 48.5355, lng: -2.7700, rayonKm: 30, // Plérin (22190)
  negatifs: ["vidange", "vidanger", "débouchage", "emploi", "recrutement", "offre d'emploi", "formation", "salaire",
    "stage", "location", "occasion", "pdf", "définition", "cours", "bricolage", "leroy merlin", "castorama", "brico"],
  groupes: [
    {
      nom: "Terrassement", url: URL("terrassement"), path1: "terrassement", path2: "plerin",
      motsCles: ["terrassement", "terrassier", "entreprise terrassement", "entreprise de terrassement", "terrassement maison",
        "terrassement terrain", "terrassement jardin", "préparation terrain", "creusement tranchée", "tranchée", "fouilles maison"],
      titres: ["Terrassier près de Plérin", "Terrassement Côtes-d'Armor", "Devis Terrassement Gratuit", "Terrassement de Terrain",
        "Tranchées et Fouilles", "Préparation de Terrain", "Terrassement Maison", "Artisan Terrassier Local", "Terrassement Jardin", "Creusement de Tranchées", ...COMMUNS_T],
      descriptions: ["Terrassement, tranchées, fouilles et préparation de terrain autour de Plérin.",
        "Construction, extension, jardin : un terrassier local étudie votre projet.", ...COMMUNS_D],
    },
    {
      nom: "Raccordement tout-à-l'égout", url: URL("raccordement"), path1: "tout-a-l-egout", path2: "plerin",
      motsCles: ["raccordement tout à l'égout", "raccordement tout a l'egout", "raccordement égout", "branchement tout à l'égout",
        "branchement égout", "raccordement assainissement collectif", "raccordement réseau assainissement", "tranchée raccordement",
        "mise en conformité tout à l'égout"],
      titres: ["Raccordement Tout-à-l'Égout", "Branchement au Réseau Égout", "Tranchée de Raccordement", "Mise en Conformité Égout",
        "Raccordement Assainissement", "Raccordement Avant Vente", "Branchement Égout Maison", "Raccordement Égout Plérin", "Terrassier pour Raccordement", "Raccordement au Collectif", ...COMMUNS_T],
      descriptions: ["Raccordement au tout-à-l'égout : tranchée, canalisation et remise en état.",
        "Obligation de raccordement ou vente de maison : faites chiffrer vos travaux.", ...COMMUNS_D],
    },
    {
      nom: "Assainissement individuel", url: URL("assainissement"), path1: "assainissement", path2: "plerin",
      motsCles: ["assainissement individuel", "assainissement non collectif", "installation fosse septique", "fosse septique",
        "fosse toutes eaux", "installation fosse toutes eaux", "micro station épuration", "micro station d'épuration",
        "filtre compact", "réhabilitation assainissement", "mise aux normes assainissement", "mise aux normes fosse septique"],
      titres: ["Assainissement Individuel", "Installation Fosse Septique", "Micro-Station d'Épuration", "Réhabilitation Assainissement",
        "Mise aux Normes SPANC", "Fosse Toutes Eaux", "Filtre Compact", "Assainissement Non Collectif", "Fosse Non Conforme ?", "Assainissement Côtes-d'Armor", ...COMMUNS_T],
      descriptions: ["Fosse toutes eaux, filtre compact, micro-station : installation et mise aux normes.",
        "Installation non conforme au contrôle SPANC ? Faites chiffrer la réhabilitation.", ...COMMUNS_D],
    },
    {
      nom: "Drainage", url: URL("drainage"), path1: "drainage", path2: "plerin",
      motsCles: ["drainage", "drainage maison", "drainage terrain", "drainage jardin", "drain périphérique", "drainage autour maison",
        "drainage fondations", "terrain humide", "humidité fondations drainage"],
      titres: ["Drainage Maison et Terrain", "Drain Périphérique", "Drainage Côtes-d'Armor", "Terrain Humide ? Drainage",
        "Drainage de Fondations", "Drainage Jardin", "Eau Autour de la Maison ?", "Drainage près de Plérin", "Pose de Drain", "Évacuation des Eaux", ...COMMUNS_T],
      descriptions: ["Drain périphérique, drainage de terrain et évacuation des eaux autour de Plérin.",
        "Humidité dans les murs ou terrain gorgé d'eau : un terrassier local intervient.", ...COMMUNS_D],
    },
  ],
};
