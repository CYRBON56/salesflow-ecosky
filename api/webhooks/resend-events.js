// api/webhooks/resend-events.js
//
// Webhook Resend : reçoit email.opened / email.clicked (et quelques events
// annexes) pour toutes les campagnes email qui passent par Resend, et met à
// jour prospection_envois (ouvert_le, nb_ouvertures, clic_le, nb_clics) en
// faisant correspondre l'event à la ligne via resend_id (= data.email_id).
//
// Vérification de signature façon Svix (c'est le format utilisé par Resend) :
// headers svix-id / svix-timestamp / svix-signature, secret RESEND_WEBHOOK_SECRET
// (valeur "whsec_...", renvoyée une seule fois à la création du webhook).
//
// Déploiement :
// 1) Ce fichier doit être accessible en POST sur /api/webhooks/resend-events
// 2) Variable d'environnement nécessaire : RESEND_WEBHOOK_SECRET
// 3) SUPABASE_URL, SUPABASE_SERVICE_KEY (déjà présentes dans le projet)

import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

export const config = {
  api: {
    bodyParser: false, // on a besoin du corps brut pour vérifier la signature
  },
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'method not allowed' });
  }

  let rawBody;
  try {
    rawBody = await lireCorpsBrut(req);
  } catch (e) {
    return res.status(400).json({ error: 'corps illisible' });
  }

  if (process.env.RESEND_WEBHOOK_SECRET) {
    const valide = verifierSignatureSvix({
      secret: process.env.RESEND_WEBHOOK_SECRET,
      id: req.headers['svix-id'],
      timestamp: req.headers['svix-timestamp'],
      signatureHeader: req.headers['svix-signature'],
      rawBody,
    });
    if (!valide) {
      return res.status(401).json({ error: 'signature invalide' });
    }
  }

  let event;
  try {
    event = JSON.parse(rawBody.toString('utf8'));
  } catch (e) {
    return res.status(400).json({ error: 'json invalide' });
  }

  try {
    const type = event?.type;
    const emailId = event?.data?.email_id;

    if (emailId && type === 'email.opened') {
      const { data: envoi } = await supabase
        .from('prospection_envois')
        .select('id, ouvert_le, nb_ouvertures')
        .eq('resend_id', emailId)
        .maybeSingle();
      if (envoi) {
        await supabase
          .from('prospection_envois')
          .update({
            ouvert_le: envoi.ouvert_le || new Date().toISOString(),
            nb_ouvertures: (envoi.nb_ouvertures || 0) + 1,
          })
          .eq('id', envoi.id);
      }
    } else if (emailId && type === 'email.clicked') {
      const { data: envoi } = await supabase
        .from('prospection_envois')
        .select('id, nb_clics')
        .eq('resend_id', emailId)
        .maybeSingle();
      if (envoi) {
        await supabase
          .from('prospection_envois')
          .update({
            clic_le: new Date().toISOString(),
            nb_clics: (envoi.nb_clics || 0) + 1,
          })
          .eq('id', envoi.id);
      }
    }

    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('Erreur webhook resend-events :', e);
    // On répond 200 quand même : on ne veut pas que Resend boucle en retry
    // indéfiniment pour une erreur de notre côté sur un simple compteur.
    return res.status(200).json({ ok: false });
  }
}

function lireCorpsBrut(req) {
  return new Promise((resolve, reject) => {
    const morceaux = [];
    req.on('data', (c) => morceaux.push(c));
    req.on('end', () => resolve(Buffer.concat(morceaux)));
    req.on('error', reject);
  });
}

function verifierSignatureSvix({ secret, id, timestamp, signatureHeader, rawBody }) {
  if (!id || !timestamp || !signatureHeader) return false;

  const secretBytes = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const contenuSigne = `${id}.${timestamp}.${rawBody.toString('utf8')}`;
  const signatureAttendue = crypto
    .createHmac('sha256', secretBytes)
    .update(contenuSigne)
    .digest('base64');

  const signaturesRecues = signatureHeader
    .split(' ')
    .map((s) => s.split(',')[1])
    .filter(Boolean);

  return signaturesRecues.some((sig) => {
    try {
      return crypto.timingSafeEqual(
        Buffer.from(sig, 'base64'),
        Buffer.from(signatureAttendue, 'base64')
      );
    } catch {
      return false;
    }
  });
}
