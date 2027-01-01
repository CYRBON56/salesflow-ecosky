// api/_resultats.js — 01/01/2027 : « Est-ce que ça marche ? », réservé à la page admin de Cyrille.
// L'artisan ne voit rien dans son espace ; Cyrille peut lui envoyer son point par mail, après relecture.
// Montants en crédit (part comprise). Seuls comptent les contacts venus de la pub, pas ceux ajoutés à la main.
import { sb, soldeDepuis, soldeAffiche, affiche } from "./_artisan-lib.js";
import { noteContact } from "./_note-contact.js";

const MIN_CONTACTS = 10, JOURS_RELANCE = 14, JOUR = 86400000;
const euro = (n) => (Number(n) || 0).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const date = (x, o) => new Date(x).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", ...o });

export function bilanResultats({ artisan, contacts, devis, mouvements }, t = Date.now()) {
  const pub = (contacts || []).filter((c) => c.source !== "ajout manuel");
  const montants = new Map();
  for (const x of devis || []) if (x.contact_id && (x.statut === "signé" || x.signe_le)) montants.set(x.contact_id, (montants.get(x.contact_id) || 0) + (Number(x.total_ht) || 0));
  const signes = pub.filter((c) => c.statut === "signé" || (montants.has(c.id) && c.statut !== "perdu"));
  const ids = new Set(signes.map((c) => c.id));
  const attente = pub.filter((c) => !ids.has(c.id) && c.statut !== "perdu" && t - new Date(c.created_at).getTime() >= JOURS_RELANCE * JOUR)
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const utilise = soldeAffiche(soldeDepuis(mouvements)).depense;
  const it = artisan.intentions; // tri de nuit des recherches Google (30 jours glissants)
  const recent = it && Number(it.clics) > 0 && it.maj && t - new Date(it.maj).getTime() < 30 * JOUR;
  const arrondi = (n) => Math.round(n * 100) / 100;
  return {
    contacts: pub.length, utilise, signes: signes.length, perdus: pub.filter((c) => c.statut === "perdu").length,
    cout_contact: pub.length && utilise ? arrondi(utilise / pub.length) : null,
    cout_chantier: signes.length && utilise ? arrondi(utilise / signes.length) : null,
    montant_signe: arrondi(signes.reduce((s, c) => s + (montants.get(c.id) || 0), 0)),
    sans_montant: signes.filter((c) => !montants.get(c.id)).length,
    froids: pub.filter((c) => noteContact(c, artisan)?.niveau === "froid").length,
    inutile: recent ? { cout: affiche(it.cout_mauvaise), clics: Number(it.mauvaise) || 0, total: Number(it.clics), exclues: Number(it.exclues) || 0, maj: it.maj } : null,
    nb_attente: attente.length,
    attente: attente.slice(0, 3).map((c) => ({ id: c.id, nom: c.nom, travaux: c.travaux, commune: c.commune, created_at: c.created_at })),
    etat: signes.length ? "signe" : !pub.length ? "vide" : pub.length < MIN_CONTACTS ? "tot" : "aucun",
  };
}

// Message proposé à Cyrille, modifiable avant l'envoi. Ni coût des recherches hors sujet, ni contacts froids : c'est à lui d'en parler.
export function messageArtisan(r, t = Date.now()) {
  const l = ["Bonjour,", "", `Voici le point sur vos annonces au ${date(t, { day: "numeric", month: "long", year: "numeric" }).replace(/^1 /, "1er ")} :`, "",
    `- Contacts reçus : ${r.contacts}`, `- Crédit utilisé : ${euro(r.utilise)}`];
  if (r.cout_contact != null) l.push(`- Coût moyen par contact : ${euro(r.cout_contact)}`);
  if (r.signes) {
    l.push(`- Chantiers signés : ${r.signes}`);
    if (r.cout_chantier != null) l.push(`- Coût par chantier signé : ${euro(r.cout_chantier)}`);
    if (r.montant_signe) l.push(`- Devis signés dans l'appli : ${euro(r.montant_signe)} HT`);
  }
  if (r.nb_attente) l.push("", `${r.nb_attente > 1 ? `${r.nb_attente} contacts reçus` : "Un contact reçu"} il y a plus de deux semaines ${r.nb_attente > 1 ? "n'ont" : "n'a"} pas encore de résultat noté. Dites-moi ce que ça a donné, signé ou perdu, en répondant à ce mail : nous saurons ce que vous coûte vraiment un chantier.`);
  l.push("", "Cyrille Bon", "Skyeco", "06 45 68 83 94");
  return l.join("\n");
}

export async function resultatsArtisan(a) {
  const [contacts, mouvements, devis] = await Promise.all([
    sb(`artisan_contacts?artisan_id=eq.${a.id}&order=created_at.desc&limit=1000&select=*`),
    sb(`artisan_mouvements?artisan_id=eq.${a.id}&limit=1000&order=created_at.desc&select=type,montant,part_pub,part_rms`),
    sb(`artisan_devis?artisan_id=eq.${a.id}&limit=1000&order=created_at.desc&select=contact_id,statut,signe_le,total_ht`),
  ]);
  const r = bilanResultats({ artisan: a, contacts, mouvements, devis });
  return { ...r, email: a.email || null, message: messageArtisan(r) };
}
