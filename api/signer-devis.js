// api/signer-devis.js
// GET  /api/signer-devis?token=xxx   -> infos du devis pour affichage
// POST /api/signer-devis             -> enregistre la signature, tamponne le PDF, notifie Cyrille
//
// Schéma confirmé (table devis) : numero, montant_ttc (numeric), type_projet,
// pdf_url, nom_client — tous en colonnes directes.
// Nécessite le package "pdf-lib" (npm i pdf-lib).

import { createClient } from '@supabase/supabase-js';
import { PDFDocument } from 'pdf-lib';
import pdfParse from 'pdf-parse';
import { Resend } from 'resend';
import { marquerAccepteDansPennylane } from './_pennylane.js';
import { sendSms } from './_sms.js';

const RIB_URL = 'https://salesflow-ecosky.vercel.app/rib-ecosky.pdf';
const resend = new Resend(process.env.RESEND_API_KEY);

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY // service_role, jamais la clé anon
);

export default async function handler(req, res) {
  if (req.method === 'GET') return handleGet(req, res);
  if (req.method === 'POST') return handlePost(req, res);
  return res.status(405).json({ error: 'Méthode non autorisée' });
}

async function handleGet(req, res) {
  const { token } = req.query;
  if (!token) return res.status(400).json({ error: 'token manquant' });

  const { data, error } = await supabase
    .from('devis')
    .select('numero, montant_ttc, type_projet, pdf_url, statut, date_signature, nom_client')
    .eq('token_signature', token)
    .single();

  if (error || !data) return res.status(404).json({ error: 'Devis introuvable' });

  const montantFormate = data.montant_ttc != null
    ? Number(data.montant_ttc).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'
    : null;

  return res.status(200).json({ ...data, montant: montantFormate });
}

async function handlePost(req, res) {
  const { token, signature, nom_signataire } = req.body || {};
  if (!token || !signature || !nom_signataire) {
    return res.status(400).json({ error: 'Champs manquants' });
  }

  const { data: devis, error: findError } = await supabase
    .from('devis')
    .select('*')
    .eq('token_signature', token)
    .single();

  if (findError || !devis) return res.status(404).json({ error: 'Devis introuvable' });
  if (devis.statut === 'signe') return res.status(409).json({ error: 'Devis déjà signé' });

  const ip = (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
  const now = new Date();

  let pdfSigneUrl = null;
  try {
    pdfSigneUrl = await tamponnerPdf({
      pdfUrl: devis.pdf_url, // [VÉRIFIER] nom de colonne
      signatureDataUrl: signature,
      nomSignataire: nom_signataire,
      ip,
      date: now,
      token
    });
  } catch (e) {
    console.error('Erreur tamponnage PDF:', e);
    // On continue quand même : la signature est enregistrée même si le PDF tamponné échoue
  }

  const { error: updateError } = await supabase
    .from('devis')
    .update({
      statut: 'signe',
      signature_image_url: signature.length < 500000 ? signature : null, // évite de stocker un base64 énorme si trop lourd
      pdf_signe_url: pdfSigneUrl,
      date_signature: now.toISOString(),
      nom_signataire,
      ip_signature: ip
    })
    .eq('token_signature', token);

  if (updateError) {
    console.error(updateError);
    return res.status(500).json({ error: 'Erreur enregistrement' });
  }

  // 26/11/2026 : le devis signé ici passe aussi en « accepté » dans Pennylane
  // (il apparaît ainsi dans l'onglet Devis > Signés du tableau de bord).
  if (devis.type_document !== 'facture') {
    try {
      const r = await marquerAccepteDansPennylane(devis.numero);
      if (!r.ok) console.error('Pennylane accepté non fait:', devis.numero, r.raison);
    } catch (e) {
      console.error('Pennylane accepté échoué:', devis.numero, e.message);
    }
  }

  const acompte = await extraireAcompte(devis.pdf_url, devis.montant_ttc);

  // 08/12/2026 : on attend les envois avant de répondre (sinon Vercel peut couper
  // la fonction en route), et le client reçoit sa confirmation avec le RIB.
  const envois = [
    ['SMS Cyrille', notifierCyrille(devis, nom_signataire, acompte)],
    ['email Cyrille', notifierCyrilleEmail(devis, nom_signataire, acompte, pdfSigneUrl)]
  ];
  if (devis.type_document !== 'facture') {
    envois.push(['confirmation client', confirmerClient(devis, acompte, pdfSigneUrl)]);
  }
  const resultats = await Promise.allSettled(envois.map(e => e[1]));
  resultats.forEach((r, i) => {
    if (r.status === 'rejected') console.error(`Envoi ${envois[i][0]} échoué:`, r.reason?.message || r.reason);
  });

  return res.status(200).json({ ok: true, pdf_signe_url: pdfSigneUrl, acompte, rib_url: RIB_URL });
}

// Cherche un pourcentage d'acompte dans le texte du devis (ex: "ACOMPTE 40% à la
// commande") et calcule le montant correspondant sur la base du montant TTC.
// Retourne null si aucune mention d'acompte n'est trouvée dans le texte.
async function extraireAcompte(pdfUrl, montantTtc) {
  if (!pdfUrl) return null;
  try {
    const bytes = await fetch(pdfUrl).then(r => r.arrayBuffer());
    const { text } = await pdfParse(Buffer.from(bytes));
    const match = text.match(/acompte[^\d%]{0,20}(\d{1,3})\s*%/i)
      || text.match(/(\d{1,3})\s*%\s*à\s+la\s+commande/i);
    if (!match) return null;
    const pourcentage = parseInt(match[1], 10);
    const montant = montantTtc != null ? Math.round(montantTtc * pourcentage) / 100 : null;
    return { pourcentage, montant };
  } catch (e) {
    console.error('Erreur extraction acompte:', e);
    return null;
  }
}

async function tamponnerPdf({ pdfUrl, signatureDataUrl, nomSignataire, ip, date, token }) {
  if (!pdfUrl) return null;

  const original = await fetch(pdfUrl).then(r => r.arrayBuffer());
  const pdfDoc = await PDFDocument.load(original);
  const pages = pdfDoc.getPages();
  const lastPage = pages[pages.length - 1];
  const { width } = lastPage.getSize();

  const pngBytes = Buffer.from(signatureDataUrl.split(',')[1], 'base64');
  const pngImage = await pdfDoc.embedPng(pngBytes);
  const sigDims = pngImage.scale(0.35);

  const marginX = 40;
  const sigY = 60;
  lastPage.drawImage(pngImage, {
    x: marginX,
    y: sigY,
    width: sigDims.width,
    height: sigDims.height
  });

  lastPage.drawText(
    `Signé électroniquement par ${nomSignataire} le ${date.toLocaleString('fr-FR')} (IP ${ip})`,
    { x: marginX, y: sigY - 14, size: 8 }
  );

  const signedBytes = await pdfDoc.save();

  const path = `devis-signes/${token}.pdf`;
  const { error: uploadError } = await supabase.storage
    .from('media') // [VÉRIFIER] nom du bucket
    .upload(path, signedBytes, { contentType: 'application/pdf', upsert: true });

  if (uploadError) throw uploadError;

  const { data: publicUrlData } = supabase.storage.from('media').getPublicUrl(path);
  return publicUrlData?.publicUrl || null;
}

async function notifierCyrilleEmail(devis, nomSignataire, acompte, pdfSigneUrl) {
  if (!process.env.RESEND_API_KEY || !process.env.OWNER_EMAIL) return; // notif email optionnelle

  let acompteTexte = '';
  if (acompte && acompte.pourcentage) {
    acompteTexte = `<p>Acompte attendu : <strong>${acompte.pourcentage}%</strong>`;
    if (acompte.montant != null) {
      acompteTexte += ` (${acompte.montant.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} €)`;
    }
    acompteTexte += '</p>';
  }

  const attachments = [];
  try {
    if (pdfSigneUrl) {
      const pdfResponse = await fetch(pdfSigneUrl);
      if (pdfResponse.ok) {
        const pdfBuffer = Buffer.from(await pdfResponse.arrayBuffer());
        attachments.push({
          filename: `Devis_signe_${devis.numero || devis.id}.pdf`,
          content: pdfBuffer.toString('base64'),
        });
      }
    }
  } catch (e) {
    console.error('Récupération PDF signé pour email échouée:', e);
  }

  await resend.emails.send({
    from: process.env.RESEND_FROM_EMAIL,
    to: process.env.OWNER_EMAIL,
    subject: `Devis ${devis.numero || ''} signé par ${nomSignataire} ✅`,
    html: `
      <p>Le devis ${devis.numero || ''} (${devis.nom_client || ''}) vient d'être signé par <strong>${nomSignataire}</strong>.</p>
      ${acompteTexte}
      ${pdfSigneUrl ? `<p><a href="${pdfSigneUrl}">Ouvrir le PDF signé</a></p>` : ''}
    `,
    attachments,
  });
}

async function notifierCyrille(devis, nomSignataire, acompte) {
  if (!process.env.TWILIO_ACCOUNT_SID) return; // notif SMS optionnelle
  const twilio = (await import('twilio')).default(
    process.env.TWILIO_ACCOUNT_SID,
    process.env.TWILIO_AUTH_TOKEN
  );
  let body = `Devis ${devis.numero || ''} signé par ${nomSignataire}. ✅`;
  if (acompte && acompte.pourcentage) {
    body += ` Acompte attendu : ${acompte.pourcentage}%`;
    if (acompte.montant != null) body += ` (${acompte.montant.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} €)`;
  }
  await twilio.messages.create({
    to: process.env.TWILIO_TO_NUMBER,
    from: process.env.TWILIO_FROM_NUMBER,
    body
  });
}

// Confirmation au client juste après sa signature : email (devis signé + RIB en
// pièces jointes) et SMS (lien vers le RIB). Un lien de paiement pourra s'ajouter ici.
async function confirmerClient(devis, acompte, pdfSigneUrl) {
  if (!devis.lead_id) return;
  const { data: lead, error } = await supabase
    .from('leads')
    .select('email, telephone')
    .eq('id', devis.lead_id)
    .single();
  if (error || !lead) throw new Error('fiche client introuvable');

  const numero = devis.numero || '';
  const montantAcompte = acompte?.montant != null
    ? acompte.montant.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'
    : null;
  const phraseAcompte = acompte?.pourcentage
    ? `Un acompte de ${acompte.pourcentage}%${montantAcompte ? ` (${montantAcompte})` : ''} est à régler à la commande, par virement.`
    : 'Le règlement se fait par virement.';
  const libelle = numero ? ` Merci d'indiquer ${numero} en libellé du virement.` : '';

  const envoyerEmail = async () => {
    if (!lead.email || !process.env.RESEND_API_KEY) return;
    const attachments = [];
    for (const [url, filename] of [[pdfSigneUrl, `Devis_signe_${numero || devis.id}.pdf`], [RIB_URL, 'RIB-RMS-EcoSky.pdf']]) {
      if (!url) continue;
      const r = await fetch(url);
      if (r.ok) attachments.push({ filename, content: Buffer.from(await r.arrayBuffer()).toString('base64') });
    }
    const { error: erreur } = await resend.emails.send({
      from: process.env.RESEND_FROM_EMAIL,
      to: lead.email,
      bcc: process.env.OWNER_EMAIL,
      subject: `Confirmation de signature – devis RMS EcoSky ${numero}`.trim(),
      html: `
        <p>Bonjour,</p>
        <p>Nous avons bien reçu la signature de votre devis ${numero}. Merci pour votre confiance.</p>
        <p>${phraseAcompte}${libelle}</p>
        <p>Vous trouverez en pièces jointes votre devis signé et notre RIB (CIC).</p>
        <p>Cyrille Bon – RMS EcoSky – 06 45 68 83 94</p>
      `,
      attachments
    });
    if (erreur) throw new Error(erreur.message);
  };

  const envoyerSms = async () => {
    if (!lead.telephone) return;
    const ok = await sendSms(lead.telephone,
      `RMS EcoSky : signature du devis ${numero} bien reçue, merci. ${phraseAcompte}${libelle} RIB : ${RIB_URL}`);
    if (!ok) throw new Error('SMS non envoyé');
  };

  const r = await Promise.allSettled([envoyerEmail(), envoyerSms()]);
  const echec = r.find(x => x.status === 'rejected');
  if (echec) throw echec.reason;
}
