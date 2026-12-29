// api/cron/sync-paiements-qonto.js — 22/12/2026
// Toutes les 15 minutes : un paiement « paid » sur le lien Qonto d'un artisan devient un crédit pub.
// Jamais pour un paiement expiré, refusé ou en attente. L'index unique (artisan_id, ref_externe) interdit le double crédit.
import { sb, envoyerMail, esc, soldeDepuis, nbEssais, noterEssai, PART_RMS, EMAIL_RMS, OFFRE_DEMARRAGE } from "../_artisan-lib.js";
import { qontoConfigure, qontoConnecte, paiementsDuLien, idLien } from "../_qonto.js";

const TVA = 1.2;
const cts = (n) => Math.round(Number(n) * 100);
async function alerter(cle, sujet, html) { // une alerte par sujet et par 24 h
  if (await nbEssais("alerte_qonto", cle, 1440)) return;
  if (await envoyerMail({ to: EMAIL_RMS, subject: sujet, html })) await noterEssai("alerte_qonto", cle);
}

// Crédite un paiement à un artisan. Renvoie false si ce paiement était déjà enregistré.
async function crediter(a, ht, p, rapport, note = "") {
  const ttc = Number(p.amount?.value);
  const part_rms = +(ht * PART_RMS).toFixed(2), part_pub = +(ht - part_rms).toFixed(2);
  const jour = new Date(p.paid_at || p.created_at).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" });
  // En cas de course entre deux passages, la base refuse le second insert (index unique)
  const cree = await sb("artisan_mouvements", { method: "POST",
    body: JSON.stringify({ artisan_id: a.id, type: "approvisionnement", montant: ht, part_rms, part_pub, libelle: `Paiement carte Qonto ${ttc} € TTC (${jour})`, ref_externe: `qonto:${p.id}` }) })
    .catch((e) => { if (/23505|409/.test(e.message)) return null; throw e; });
  if (!cree?.length) return false;
  const solde = soldeDepuis(await sb(`artisan_mouvements?artisan_id=eq.${a.id}&select=type,montant,part_rms,part_pub`)).solde;
  // L'avance de RMS s'arrête : l'arrêt automatique reprend dès que le solde est repassé au-dessus du seuil de 10 %
  const protege = solde > part_pub * 0.1;
  await sb(`artisans_clients?id=eq.${a.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ alerte_bas_le: null, ...(protege ? { arret_auto_suspendu: false } : {}) }) });
  rapport.credites.push({ entreprise: a.entreprise, ht, solde });
  await envoyerMail({ to: EMAIL_RMS, subject: `💶 ${a.entreprise} : ${ht} € crédités`, html: `<p>Paiement Qonto de ${ttc} € TTC reçu le ${jour}.</p><p>Crédit ajouté : <b>${ht} €</b> (dont ${part_pub} € de pub).<br>Budget pub restant, dépassement déduit : <b>${solde.toFixed(2)} €</b>.</p>${protege ? "" : "<p>⚠️ Le solde reste trop bas : les pubs ne sont pas entièrement couvertes.</p>"}${note}` });
  return true;
}

const memeMontant = (p, ht) => p.amount?.currency === "EUR" && Math.abs(cts(p.amount?.value) - cts(ht * TVA)) <= 1;

// 29/12/2026 : offre de démarrage. Le lien est commun à tous : on retrouve l'artisan par le mail du payeur,
// sinon par l'ouverture de la page de paiement dans les 24 h précédentes, à condition qu'un seul corresponde.
// Au moindre doute, rien n'est crédité : Cyrille est prévenu.
export function trouverArtisan(p, artisans, ouvertures) {
  const mail = String(p.debitor_email || "").trim().toLowerCase();
  const parMail = mail ? artisans.filter((a) => String(a.email || "").trim().toLowerCase() === mail) : [];
  if (parMail.length === 1) return parMail[0];
  if (parMail.length > 1) return null;
  const paye = new Date(p.created_at || p.paid_at).getTime();
  const ids = new Set(ouvertures.filter((o) => { const t = new Date(o.le).getTime(); return t <= paye + 60000 && t >= paye - 86400000; }).map((o) => String(o.cle)));
  const parOuverture = artisans.filter((a) => ids.has(String(a.id)));
  return parOuverture.length === 1 && ids.size === 1 ? parOuverture[0] : null;
}

async function crediterDemarrage(rapport) {
  const payes = (await paiementsDuLien(idLien(OFFRE_DEMARRAGE.lien))).filter((p) => p.status === "paid" && p.id);
  if (!payes.length) return;
  const refs = payes.map((p) => `"qonto:${p.id}"`).join(",");
  const deja = new Set((await sb(`artisan_mouvements?ref_externe=in.(${encodeURIComponent(refs)})&select=ref_externe`) || []).map((m) => m.ref_externe));
  const nouveaux = payes.filter((p) => !deja.has(`qonto:${p.id}`));
  if (!nouveaux.length) return;
  const artisans = await sb("artisans_clients?actif=eq.true&select=id,entreprise,email") || [];
  const ouvertures = await sb("securite_essais?type=eq.offre_demarrage&select=cle,le") || [];
  for (const p of nouveaux) {
    const qui = `paiement de démarrage de ${p.amount?.value} € (${p.debitor_email || "mail inconnu"})`;
    if (!memeMontant(p, OFFRE_DEMARRAGE.ht)) { rapport.erreurs.push(`${qui} : montant inattendu, à vérifier`); continue; }
    const a = trouverArtisan(p, artisans, ouvertures);
    if (!a) { rapport.erreurs.push(`${qui} : artisan non reconnu, à créditer à la main`); continue; }
    if ((await sb(`artisan_mouvements?artisan_id=eq.${a.id}&type=eq.approvisionnement&select=id&limit=1`) || []).length) { rapport.erreurs.push(`${a.entreprise} : ${qui} alors qu'il a déjà payé une fois, à vérifier`); continue; }
    await crediter(a, OFFRE_DEMARRAGE.ht, p, rapport, `<p><b>Offre de démarrage.</b> Payeur : ${esc(p.debitor_email || "mail inconnu")}. Vérifiez que c'est bien cet artisan.</p><p>À faire par vous : mettre ses annonces en ligne, les arrêter à 5 contacts, et ajouter la part de Skyeco (jusqu'à 75 €) si son crédit est épuisé avant.</p>`);
  }
}

export async function crediterPaiements() {
  const rapport = { credites: [], erreurs: [] };
  const artisans = await sb("artisans_clients?actif=eq.true&or=(liens_paiement.not.is.null,lien_paiement.not.is.null)&select=id,entreprise,liens_paiement,arret_auto_suspendu") || [];
  const liens = new Map(); // identifiant du lien → { artisan, ht }
  for (const a of artisans) for (const [ht, url] of Object.entries(a.liens_paiement || {})) {
    const id = idLien(url); if (!id || !(Number(ht) > 0)) continue;
    liens.set(id, liens.has(id) ? { partage: true } : { a, ht: Number(ht) });
  }
  for (const [id, l] of liens) {
    if (l.partage) { rapport.erreurs.push(`Lien ${id} utilisé par plusieurs artisans : à créditer à la main`); continue; }
    try {
      const payes = (await paiementsDuLien(id)).filter((p) => p.status === "paid" && p.id);
      if (!payes.length) continue;
      const deja = new Set((await sb(`artisan_mouvements?artisan_id=eq.${l.a.id}&type=eq.approvisionnement&select=ref_externe`) || []).map((m) => m.ref_externe));
      for (const p of payes) {
        const ref = `qonto:${p.id}`; if (deja.has(ref)) continue;
        if (!memeMontant(p, l.ht)) { rapport.erreurs.push(`${l.a.entreprise} : paiement de ${p.amount?.value} ${p.amount?.currency} différent du montant attendu, à vérifier`); continue; }
        await crediter(l.a, l.ht, p, rapport);
      }
    } catch (e) { rapport.erreurs.push(`${l.a.entreprise} : ${e.message.slice(0, 200)}`); }
  }
  try { await crediterDemarrage(rapport); } catch (e) { rapport.erreurs.push(`Offre de démarrage : ${e.message.slice(0, 200)}`); }
  if (rapport.erreurs.length) await alerter(rapport.erreurs.join("|").slice(0, 180), "⚠️ Crédit automatique Qonto : à vérifier", `<p>${rapport.erreurs.map(esc).join("<br>")}</p><p>Si la connexion est refusée, ouvrez à nouveau /api/qonto-oauth depuis le tableau de bord.</p>`);
  return rapport;
}

export default async function handler(req, res) {
  if (process.env.CRON_SECRET && req.headers["authorization"] !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ ok: false });
  if (!qontoConfigure() || !(await qontoConnecte())) return res.json({ ok: true, ignore: "Qonto pas encore connecté" });
  try { const r = await crediterPaiements(); return res.json({ ok: true, credites: r.credites.length, erreurs: r.erreurs.length }); }
  catch (e) { console.error("sync-paiements-qonto:", e.message); return res.status(500).json({ ok: false }); }
}
