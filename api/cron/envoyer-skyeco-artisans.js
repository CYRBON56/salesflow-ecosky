// api/cron/envoyer-skyeco-artisans.js
//
// Campagne email "Skyeco Pro" aux artisans/commerçants (relance de la
// campagne historique, qui tournait par SMS) : présentation de l'appli
// Skyeco par Cyrille Bon lui-même, avec sa photo, vidéo + lien d'inscription,
// promesse 5 à 8 contacts qualifiés garantis pour 150 € HT sur 95% du
// territoire.
//
// Source : prospects_paysagiste (déjà équipée pour ça : email_envoye,
// opt_out, bounced, lot_envoi...). On exclut aussi toute adresse déjà en
// liste STOP sur une autre campagne (prospection_stop), par cohérence.
//
// Envoi par lots de 100 via l'API batch de Resend (rapide, jusqu'à
// ENVOI_PAR_JOUR par passage). Un mail récap est envoyé à RMS à la fin.
//
// Déploiement :
// 1) Ajouter dans vercel.json :
//      { "path": "/api/cron/envoyer-skyeco-artisans", "schedule": "0 8 * * 1-6" }
// 2) Variables d'environnement nécessaires (déjà présentes dans le projet
//    Vercel) : SUPABASE_URL, SUPABASE_SERVICE_KEY, RESEND_API_KEY,
//    RESEND_FROM_EMAIL, EMAIL_RMS. Optionnelle : ENVOI_PAR_JOUR (déf. 1000).

import { createClient } from '@supabase/supabase-js';

const CAMPAGNE = 'skyeco_pro_email';
const PAR_JOUR = Number(process.env.ENVOI_PAR_JOUR || 1000);
const TAILLE_LOT = 100; // max accepté par l'API batch de Resend
const EXPEDITEUR = process.env.RESEND_FROM_EMAIL;
const EMAIL_RMS = process.env.EMAIL_RMS || process.env.OWNER_EMAIL || 'infos@ecosky.fr';
const LIEN_INSCRIPTION = 'https://www.skyeco.fr/inscription';
const PHOTO_CYRILLE = 'https://skyeco.fr/signature/cyrille-bon.jpg';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

export default async function handler(req, res) {
  if (process.env.CRON_SECRET) {
    const auth = req.headers['authorization'];
    if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
      return res.status(401).json({ error: 'unauthorized' });
    }
  }

  const resultats = { eligibles: 0, envoyes: 0, erreurs: 0 };

  try {
    // Adresses déjà désinscrites sur n'importe quelle autre campagne mail
    const { data: stops } = await supabase.from('prospection_stop').select('email');
    const emailsStop = new Set((stops || []).map((s) => (s.email || '').toLowerCase()));

    const { data: candidats, error } = await supabase
      .from('prospects_paysagiste')
      .select('id, nom_entreprise, ville, email')
      .not('email', 'is', null)
      .neq('email', '')
      .or('email_envoye.is.null,email_envoye.eq.false')
      .or('opt_out.is.null,opt_out.eq.false')
      .or('bounced.is.null,bounced.eq.false')
      .limit(PAR_JOUR);

    if (error) throw error;

    const aEnvoyer = (candidats || []).filter((c) => !emailsStop.has((c.email || '').toLowerCase()));
    resultats.eligibles = aEnvoyer.length;

    for (let i = 0; i < aEnvoyer.length; i += TAILLE_LOT) {
      const lot = aEnvoyer.slice(i, i + TAILLE_LOT);
      const emails = lot.map((c) => construireEmail(c));

      try {
        const r = await fetch('https://api.resend.com/emails/batch', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify(emails),
        });
        const data = await r.json();
        if (!r.ok) throw new Error(data?.message || 'Echec envoi batch Resend');

        // Le batch Resend renvoie les ids dans le même ordre que les emails envoyés
        const resendIds = (data?.data || []).map((d) => d.id);

        const maintenant = new Date().toISOString();
        const ids = lot.map((c) => c.id);
        await supabase
          .from('prospects_paysagiste')
          .update({ email_envoye: true, date_envoi_email: maintenant, lot_envoi: CAMPAGNE })
          .in('id', ids);

        await supabase.from('prospection_envois').insert(
          lot.map((c, idx) => ({
            email: c.email,
            campagne: CAMPAGNE,
            envoye_le: maintenant,
            statut: 'envoye',
            nom: c.nom_entreprise,
            resend_id: resendIds[idx] || null,
          }))
        );

        resultats.envoyes += lot.length;
      } catch (e) {
        console.error('Erreur lot Skyeco artisans:', e.message);
        resultats.erreurs += lot.length;
      }
    }

    await envoyerRecap(resultats);
    return res.status(200).json(resultats);
  } catch (e) {
    console.error('Erreur envoyer-skyeco-artisans :', e);
    return res.status(500).json({ error: e.message, ...resultats });
  }
}

function construireEmail(c) {
  const nom = c.nom_entreprise || 'Bonjour';
  const ville = c.ville ? ` à ${escapeHtml(c.ville)}` : '';
  const sujet = `Artisan comme vous, je vous donne 5 à 8 clients qualifiés par mois pour 150 € HT`;

  const texte = `Bonjour,

Je suis artisan moi-même (EcoSky by RMS, bâtiment/VRD). Pendant longtemps, j'ai payé des boîtes de marketing très cher pour des résultats décevants, voire carrément déficitaires.

Depuis que l'IA est arrivée dans le commerce, j'ai pu développer mon propre outil : Skyeco. Pour moi, c'est le concept idéal pour un artisan : on n'engage pas son budget à l'aveugle, puisque le résultat est garanti.

Concrètement, l'appli va chercher pour vous un maximum de prospects qualifiés dans votre secteur${c.ville ? ` (${c.ville})` : ''}, à vous ensuite de les transformer en clients.

Laissez-nous vous convaincre avec notre vidéo (2 minutes), vous ne serez pas déçu : ${LIEN_INSCRIPTION}

La promesse : 5 à 8 contacts qualifiés garantis pour 150 € HT, sur 95 % du territoire.

Si vous préférez qu'on en parle de vive voix, appelez-moi directement au 06 45 68 83 94.

Si vous ne souhaitez plus recevoir ce type de message, répondez simplement "STOP" à cet email.

Cordialement,
Cyrille Bon
Fondateur de Skyeco, l'appli des artisans/commerçants`;

  const html = `
    <div style="font-family:Arial,sans-serif;font-size:15px;color:#222;line-height:1.55;max-width:560px">
      <table cellpadding="0" cellspacing="0" border="0" style="margin-bottom:18px">
        <tr>
          <td style="padding-right:14px;vertical-align:middle">
            <img src="${PHOTO_CYRILLE}" alt="Cyrille Bon" width="72" height="88" style="display:block;border-radius:8px">
          </td>
          <td style="vertical-align:middle">
            <strong style="font-size:16px">Cyrille Bon</strong><br>
            <span style="color:#555">Fondateur de Skyeco, l'appli des artisans/commerçants</span>
          </td>
        </tr>
      </table>

      <p>Bonjour,</p>
      <p>Je suis artisan moi-même (EcoSky by RMS, bâtiment/VRD). Pendant longtemps, j'ai payé des boîtes de marketing très cher pour des résultats décevants, voire carrément déficitaires.</p>
      <p>Depuis que l'IA est arrivée dans le commerce, j'ai pu développer mon propre outil : <strong>Skyeco</strong>. Pour moi, c'est le concept idéal pour un artisan : on n'engage pas son budget à l'aveugle, puisque le résultat est garanti.</p>
      <p>Concrètement, l'appli va chercher pour vous un maximum de prospects qualifiés dans votre secteur${ville}, à vous ensuite de les transformer en clients.</p>
      <p>Laissez-nous vous convaincre avec notre vidéo (2 minutes), vous ne serez pas déçu :</p>
      <p style="text-align:center;margin:24px 0">
        <a href="${LIEN_INSCRIPTION}" style="background:#1a7a4c;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold">Voir la vidéo et s'inscrire</a>
      </p>
      <p><strong>La promesse : 5 à 8 contacts qualifiés garantis pour 150 € HT</strong>, sur 95 % du territoire.</p>
      <p>Si vous préférez qu'on en parle de vive voix, appelez-moi directement au <strong>06 45 68 83 94</strong>.</p>
      <p style="color:#777;font-size:13px">Si vous ne souhaitez plus recevoir ce type de message, répondez simplement "STOP" à cet email.</p>
      <p>Cordialement,<br>Cyrille Bon<br>Fondateur de Skyeco, l'appli des artisans/commerçants</p>
    </div>`;

  return {
    from: EXPEDITEUR,
    to: [c.email],
    subject: sujet,
    text: texte,
    html,
  };
}

async function envoyerRecap(resultats) {
  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        from: EXPEDITEUR,
        to: [EMAIL_RMS],
        subject: `📧 Campagne Skyeco artisans : ${resultats.envoyes} mails envoyés`,
        text: `Campagne email Skyeco artisans (prospects_paysagiste) :\n\n${resultats.envoyes} envoyés\n${resultats.erreurs} erreurs\n${resultats.eligibles} éligibles traités au total.`,
      }),
    });
  } catch (e) {
    console.error('Erreur envoi récap Skyeco artisans:', e.message);
  }
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
