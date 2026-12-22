// api/cron/sync-paiements-qonto.js — 22/12/2026
// Toutes les 15 minutes : un paiement « paid » sur le lien Qonto d'un artisan devient un crédit pub.
// Jamais pour un paiement expiré, refusé ou en attente. L'index unique (artisan_id, ref_externe) interdit le double crédit.
import { sb, envoyerMail, esc, soldeDepuis, nbEssais, noterEssai, PART_RMS, EMAIL_RMS } from "../_artisan-lib.js";
import { qontoConfigure, qontoConnecte, paiementsDuLien, idLien } from "../_qonto.js";

const TVA = 1.2;
const cts = (n) => Math.round(Number(n) * 100);
async function alerter(cle, sujet, html) { // une alerte par sujet et par 24 h
  if (await nbEssais("alerte_qonto", cle, 1440)) return;
  if (await envoyerMail({ to: EMAIL_RMS, subject: sujet, html })) await noterEssai("alerte_qonto", cle);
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
        const ttc = Number(p.amount?.value);
        if (p.amount?.currency !== "EUR" || Math.abs(cts(ttc) - cts(l.ht * TVA)) > 1) { rapport.erreurs.push(`${l.a.entreprise} : paiement de ${p.amount?.value} ${p.amount?.currency} différent du montant attendu, à vérifier`); continue; }
        const part_rms = +(l.ht * PART_RMS).toFixed(2), part_pub = +(l.ht - part_rms).toFixed(2);
        const jour = new Date(p.paid_at || p.created_at).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" });
        // En cas de course entre deux passages, la base refuse le second insert (index unique)
        const cree = await sb("artisan_mouvements", { method: "POST",
          body: JSON.stringify({ artisan_id: l.a.id, type: "approvisionnement", montant: l.ht, part_rms, part_pub, libelle: `Paiement carte Qonto ${ttc} € TTC (${jour})`, ref_externe: ref }) })
          .catch((e) => { if (/23505|409/.test(e.message)) return null; throw e; });
        if (!cree?.length) continue;
        const solde = soldeDepuis(await sb(`artisan_mouvements?artisan_id=eq.${l.a.id}&select=type,montant,part_rms,part_pub`)).solde;
        // L'avance de RMS s'arrête : l'arrêt automatique reprend dès que le solde est repassé au-dessus du seuil de 10 %
        const protege = solde > part_pub * 0.1;
        await sb(`artisans_clients?id=eq.${l.a.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ alerte_bas_le: null, ...(protege ? { arret_auto_suspendu: false } : {}) }) });
        rapport.credites.push({ entreprise: l.a.entreprise, ht: l.ht, solde });
        await envoyerMail({ to: EMAIL_RMS, subject: `💶 ${l.a.entreprise} : ${l.ht} € crédités`, html: `<p>Paiement Qonto de ${ttc} € TTC reçu le ${jour}.</p><p>Crédit ajouté : <b>${l.ht} €</b> (dont ${part_pub} € de pub).<br>Budget pub restant, dépassement déduit : <b>${solde.toFixed(2)} €</b>.</p>${protege ? "" : "<p>⚠️ Le solde reste trop bas : les pubs ne sont pas entièrement couvertes.</p>"}` });
      }
    } catch (e) { rapport.erreurs.push(`${l.a.entreprise} : ${e.message.slice(0, 200)}`); }
  }
  if (rapport.erreurs.length) await alerter(rapport.erreurs.join("|").slice(0, 180), "⚠️ Crédit automatique Qonto : à vérifier", `<p>${rapport.erreurs.map(esc).join("<br>")}</p><p>Si la connexion est refusée, ouvrez à nouveau /api/qonto-oauth depuis le tableau de bord.</p>`);
  return rapport;
}

export default async function handler(req, res) {
  if (process.env.CRON_SECRET && req.headers["authorization"] !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ ok: false });
  if (!qontoConfigure() || !(await qontoConnecte())) return res.json({ ok: true, ignore: "Qonto pas encore connecté" });
  try { const r = await crediterPaiements(); return res.json({ ok: true, credites: r.credites.length, erreurs: r.erreurs.length }); }
  catch (e) { console.error("sync-paiements-qonto:", e.message); return res.status(500).json({ ok: false }); }
}
