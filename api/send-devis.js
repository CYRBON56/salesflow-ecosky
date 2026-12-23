import { refuserSansSession } from "./_garde.js";
import { createClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import twilio from "twilio";
import crypto from "crypto";
import { tousLesDevis, sequenceDevis } from "./_pennylane.js";
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);
const resend = new Resend(process.env.RESEND_API_KEY);
const twilioClient = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
// Le RIB est un fichier statique servi par le site lui-même (public/rib-ecosky.pdf).
const RIB_URL = "https://salesflow-ecosky.vercel.app/rib-ecosky.pdf";
const SITE_URL = "https://salesflow-ecosky.vercel.app";

// 04/12/2026 : les liens « publics » Pennylane expirent (le client voyait une page blanche).
// On récupère un PDF valide (lien enregistré, sinon lien frais demandé à Pennylane), on le
// copie dans notre stockage (bucket public « media ») et ce lien stable remplace l'ancien.
async function estPdf(url) {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    return buf.length > 1000 && buf.slice(0, 4).toString() === "%PDF" ? buf : null;
  } catch { return null; }
}
async function pdfFiable(devis) {
  const stockage = `${process.env.SUPABASE_URL}/storage/v1/object/public/media/devis/`;
  if (devis.pdf_url && devis.pdf_url.startsWith(stockage)) {
    const b = await estPdf(devis.pdf_url);
    if (b) return { buffer: b, url: devis.pdf_url };
  }
  let buffer = devis.pdf_url ? await estPdf(devis.pdf_url) : null;
  if (!buffer && devis.numero) {
    const seq = sequenceDevis(devis.numero);
    const q = seq && (await tousLesDevis()).find((x) => sequenceDevis(x.quote_number || x.label) === seq);
    if (q && q.public_file_url) buffer = await estPdf(q.public_file_url);
  }
  if (!buffer) throw new Error("PDF du devis introuvable (lien expiré et devis absent de Pennylane)");
  // Nom impossible à deviner (comme les liens publics Pennylane) : le devis n'est lisible
  // que par qui a reçu le lien.
  const nom = `${crypto.randomBytes(24).toString("hex")}.pdf`;
  const up = await fetch(`${process.env.SUPABASE_URL}/storage/v1/object/media/devis/${nom}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`, "Content-Type": "application/pdf", "x-upsert": "true" },
    body: buffer,
  });
  if (!up.ok) throw new Error(`Stockage PDF : ${up.status} ${await up.text()}`);
  const url = stockage + nom;
  await supabase.from("devis").update({ pdf_url: url }).eq("id", devis.id);
  return { buffer, url };
}

export default async function handler(req, res) {
  if (refuserSansSession(req, res)) return;
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Méthode non autorisée" });
  }
  try {
    const { devis_id, channels, message, inclure_rib, lien_paiement } = req.body; // channels: ["email", "sms"]
    if (!devis_id || !Array.isArray(channels) || channels.length === 0) {
      return res.status(400).json({ error: "Champs manquants (devis_id, channels)" });
    }
    const { data: devis, error: devisError } = await supabase
      .from("devis")
      .select("*, leads(prenom, nom, email, telephone)")
      .eq("id", devis_id)
      .single();
    if (devisError || !devis) {
      return res.status(404).json({ error: "Devis introuvable" });
    }
    const lead = devis.leads;
    // Facture : pas de signature, mais un lien de paiement en ligne (optionnel,
    // ex: lien Qonto) que l'on mémorise sur la ligne pour les renvois.
    const estFacture = devis.type_document === "facture";
    const libelleDoc = estFacture ? "facture" : "devis";
    let lienPaiement = (lien_paiement && lien_paiement.trim()) || devis.lien_paiement || null;
    if (lien_paiement && lien_paiement.trim() && lien_paiement.trim() !== devis.lien_paiement) {
      await supabase.from("devis").update({ lien_paiement: lien_paiement.trim() }).eq("id", devis_id);
    }
    const texteMessage = (message && message.trim())
      || devis.message_perso
      || (estFacture
        ? `RMS EcoSky - Bonjour, veuillez trouver votre facture${devis.numero ? ` n° ${devis.numero}` : ''}. Merci pour votre confiance, l'équipe RMS EcoSky.`
        : `RMS EcoSky - Bonjour, voici votre devis${devis.numero ? ` n° ${devis.numero}` : ''}. Vous pouvez le consulter et le signer en ligne via le lien ci-dessous. À bientôt, l'équipe RMS EcoSky.`);

    // Lien de signature électronique (nécessite la migration sql-signature-devis.sql).
    // Si le devis n'a pas encore de token (ex: créé via l'ancien écran d'upload
    // sur sms-recus.html), on le génère et on le sauvegarde ici, à la volée.
    let tokenSignature = devis.token_signature;
    if (!tokenSignature && !estFacture) {
      tokenSignature = crypto.randomUUID();
      await supabase.from("devis").update({ token_signature: tokenSignature }).eq("id", devis_id);
    }
    const lienSignature = estFacture ? null : `${SITE_URL}/signature-devis.html?token=${tokenSignature}`;

    const pdf = await pdfFiable(devis);
    devis.pdf_url = pdf.url;
    const results = { email: null, sms: null };
    // --- Email (via Resend), PDF du devis + RIB (si coché) en pièce jointe ---
    if (channels.includes("email")) {
      if (!lead?.email) {
        results.email = { sent: false, reason: "Pas d'email sur cette fiche" };
      } else {
        const pdfBuffer = pdf.buffer;
        const attachments = [
          {
            filename: `${estFacture ? "Facture" : "Devis"}_${devis.numero || devis_id}.pdf`,
            content: pdfBuffer.toString("base64"),
          },
        ];
        if (inclure_rib) {
          const ribResponse = await fetch(RIB_URL);
          if (ribResponse.ok) {
            const ribBuffer = Buffer.from(await ribResponse.arrayBuffer());
            attachments.push({
              filename: "RIB-RMS-EcoSky.pdf",
              content: ribBuffer.toString("base64"),
            });
          }
        }
        await resend.emails.send({
          from: process.env.RESEND_FROM_EMAIL,
          to: lead.email,
          bcc: process.env.OWNER_EMAIL,
          subject: `Votre ${libelleDoc} RMS EcoSky${devis.numero ? ` n° ${devis.numero}` : ""}`,
          html: `
            <p>${texteMessage.replace(/\n/g, "<br>")}</p>
            ${lienSignature ? `<p><a href="${lienSignature}" style="background:#0f7a4a;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;display:inline-block;">Signer le devis en ligne</a></p>` : ""}
            ${lienPaiement ? `<p><a href="${lienPaiement}" style="background:#0f7a4a;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;display:inline-block;">Payer en ligne par carte</a></p>` : ""}
            <p>N'hésitez pas à nous contacter pour toute question.</p>
            <p>L'équipe RMS EcoSky</p>
          `,
          attachments,
        });
        await supabase.from("devis").update({ envoye_email_at: new Date().toISOString() }).eq("id", devis_id);
        results.email = { sent: true };
      }
    }
    // --- SMS (via Twilio), message personnalisé + lien devis + lien signature + lien RIB (si coché) ---
    if (channels.includes("sms")) {
      if (!lead?.telephone) {
        results.sms = { sent: false, reason: "Pas de téléphone sur cette fiche" };
      } else {
        let corps = `${texteMessage}\n${estFacture ? "Facture" : "Devis"} : ${devis.pdf_url}`;
        if (lienSignature) corps += `\nSigner : ${lienSignature}`;
        if (lienPaiement) corps += `\nPayer par carte : ${lienPaiement}`;
        if (inclure_rib) corps += `\nRIB : ${RIB_URL}`;
        await twilioClient.messages.create({
          from: process.env.TWILIO_FROM_NUMBER,
          to: lead.telephone,
          body: corps,
        });
        await supabase.from("devis").update({ envoye_sms_at: new Date().toISOString() }).eq("id", devis_id);
        results.sms = { sent: true };
      }
    }
    return res.status(200).json({ results });
  } catch (err) {
    console.error("Erreur send-devis:", err);
    return res.status(500).json({ error: "Erreur serveur : " + (err.message || "") });
  }
}
