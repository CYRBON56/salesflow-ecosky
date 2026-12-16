// api/devis-artisan.js
// Lien public envoyé au client de l'artisan :
//   GET  ?t=JETON          → le devis (pour la page devis-signature.html)
//   GET  ?t=JETON&pdf=1    → le devis en PDF (signé si le client a signé)
//   POST { t, nom, signature, accepte } → signature électronique
import { sb, esc, envoyerMail, telInter, EMAIL_RMS } from "./_artisan-lib.js";
import { sendSms } from "./_sms.js";
import { devisPdf } from "./_devis-artisan.js";

async function charger(t) {
  if (!t || !/^[a-f0-9]{40,64}$/.test(String(t))) return null;
  const rows = await sb(`artisan_devis?token=eq.${t}&select=*`);
  const d = rows?.[0];
  if (!d) return null;
  const [a, c] = await Promise.all([
    sb(`artisans_clients?id=eq.${d.artisan_id}&select=id,slug,entreprise,adresse,telephone,email,siret,tva_intra,assurance,logo,iban,bic,forme_juridique,rcs,conditions_paiement`),
    d.contact_id ? sb(`artisan_contacts?id=eq.${d.contact_id}&select=id,nom,adresse,commune,telephone,email`) : [null],
  ]);
  return { devis: d, artisan: a?.[0] || {}, contact: c?.[0] || null };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method === "GET") {
      const x = await charger(req.query?.t);
      if (!x) return res.status(404).json({ ok: false, erreur: "Devis introuvable" });
      if (req.query.pdf) {
        const buf = await devisPdf(x.devis, x.artisan, x.contact);
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `inline; filename="Devis-${x.devis.numero}.pdf"`);
        return res.send(buf);
      }
      const { signature_png, signe_ip, token, ...devis } = x.devis;
      const { logo, iban, bic, ...artisanPublic } = x.artisan;
      return res.json({ ok: true, devis, artisan: { ...artisanPublic, a_un_logo: !!logo }, contact: x.contact ? { nom: x.contact.nom } : null });
    }

    if (req.method !== "POST") return res.status(405).json({ ok: false });
    const b = req.body || {};
    const x = await charger(b.t);
    if (!x) return res.status(404).json({ ok: false, erreur: "Devis introuvable" });
    if (x.devis.statut === "signé") return res.json({ ok: true, deja: true });
    const nom = String(b.nom || "").trim().slice(0, 120);
    const sig = String(b.signature || "");
    if (!b.accepte || nom.length < 2 || !sig.startsWith("data:image/png;base64,") || sig.length > 400000) {
      return res.status(400).json({ ok: false, erreur: "Merci d'indiquer votre nom, de signer et de cocher « Bon pour accord »." });
    }
    const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim().slice(0, 60);
    const maintenant = new Date().toISOString();
    await sb(`artisan_devis?id=eq.${x.devis.id}`, {
      method: "PATCH", prefer: "return=minimal",
      body: JSON.stringify({ statut: "signé", signature_nom: nom, signature_png: sig, signe_le: maintenant, signe_ip: ip }),
    });
    if (x.devis.contact_id) {
      await sb(`artisan_contacts?id=eq.${x.devis.contact_id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ statut: "signé" }) });
    }

    const lienPdf = `https://${req.headers.host}/api/devis-artisan?t=${x.devis.token}&pdf=1`;
    const lienEspace = `https://${req.headers.host}/artisan.html?a=${encodeURIComponent(x.artisan.slug || "")}`;
    const montant = Number(x.devis.total_ttc).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
    const html = `<p>✅ Le devis <b>${esc(x.devis.numero)}</b> (${esc(montant)} TTC) vient d'être <b>signé</b> par ${esc(nom)}.</p>
<p><a href="${lienPdf}">Télécharger le devis signé (PDF)</a></p><p><a href="${lienEspace}">Ouvrir mon espace</a></p>`;
    await Promise.all([
      x.artisan.email ? envoyerMail({ to: x.artisan.email, subject: `Devis signé : ${x.devis.numero} – ${nom}`, html }) : null,
      envoyerMail({ to: EMAIL_RMS, subject: `[${x.artisan.entreprise}] Devis signé ${x.devis.numero}`, html }),
      x.artisan.telephone
        ? sendSms(telInter(x.artisan.telephone), `Devis ${x.devis.numero} signé par ${nom} (${montant} TTC). PDF : ${lienPdf}`)
        : null,
    ].map((p) => Promise.resolve(p).catch((e) => console.error("devis signé, prévenir:", e.message))));
    return res.json({ ok: true, pdf: lienPdf });
  } catch (e) {
    console.error("devis-artisan:", e);
    return res.status(500).json({ ok: false, erreur: "Erreur serveur" });
  }
}
