// api/cron/envoyer-skyeco-artisans.js
//
// Campagne email "Skyeco Pro" aux artisans/commerçants (relance de la
// campagne historique, qui tournait par SMS) : présentation de l'appli
// Skyeco par Cyrille Bon lui-même, avec sa photo, vidéo + lien d'inscription.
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
const LIEN_INSCRIPTION = 'https://www.skyeco.fr/inscription?utm_source=mail&v=voeux';
const IMAGE_VIDEO = 'https://www.skyeco.fr/signature/video-audit.jpg';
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
    // Arrêt depuis la page de suivi (skyeco.fr/suivi)
    const { data: arret } = await supabase.from('app_secrets').select('valeur').eq('cle', 'campagne_mail_pause').maybeSingle();
    if (arret?.valeur === '1') return res.status(200).json({ rien: 'envoi en pause' });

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

export function construireEmail(c) {
  // Numéro du prospect dans le lien : la page signale la visite (api/audit.js, action « visite »)
  const lien = `${LIEN_INSCRIPTION}&e=${encodeURIComponent(c.id)}`;
  // 01/01/2027 : vœux, « on vous trouve des clients », satisfait ou arrêté, à la demande de Cyrille. Jamais de nombre de clients garanti.
  const sujet = 'Bonne année 2027 ! Besoin de clients ? Ce mail est fait pour vous';

  const texte = `Bonne année 2027 !

Vous avez besoin de clients ? Ce mail est fait pour vous. On vous trouve des clients.

Moi, c'est Cyrille. Je suis artisan depuis 20 ans et j'ai créé Skyeco pour ça : on fait votre publicité près de chez vous, et les personnes qui ont un projet arrivent directement sur votre téléphone.

SATISFAIT OU ARRÊTÉ
- Pas de forfait
- Pas d'engagement
- Vous arrêtez quand vous voulez

Cliquez ici, vous ne serez pas déçu : ${lien}

Commencez par l'audit gratuit : votre métier, votre ville, et vous voyez tout de suite combien de contacts vous pouvez espérer pour 150 € HT.

Faire mon audit gratuit : ${lien}

Une question ? Appelez-moi au 06 45 68 83 94.

Cyrille Bon, fondateur de Skyeco

Vous ne voulez plus de mail de ma part ? Répondez STOP.`;

  const html = `
    <div style="font-family:Arial,sans-serif;font-size:15px;color:#222;line-height:1.55;max-width:560px">
      <p style="font-size:24px;line-height:1.25;font-weight:bold;color:#1a7a4c;margin:0 0 14px">Bonne année 2027 !</p>
      <p style="font-size:19px;line-height:1.35;margin:0 0 16px"><strong>Vous avez besoin de clients ? Ce mail est fait pour vous. On vous trouve des clients.</strong></p>
      <p>Moi, c'est Cyrille. Je suis artisan depuis 20 ans et j'ai créé <strong>Skyeco</strong> pour ça : on fait votre publicité près de chez vous, et les personnes qui ont un projet arrivent directement sur votre téléphone.</p>
      <div style="background:#eef7f1;border-left:5px solid #1a7a4c;padding:14px 18px;margin:18px 0">
        <strong style="font-size:19px;color:#1a7a4c">Satisfait ou arrêté</strong><br>
        ✅ Pas de forfait<br>
        ✅ Pas d'engagement<br>
        ✅ Vous arrêtez quand vous voulez
      </div>
      <p style="text-align:center;margin:20px 0 8px">
        <a href="${lien}" style="color:#1a7a4c;font-size:18px;font-weight:bold">👇 Cliquez ici, vous ne serez pas déçu</a>
      </p>
      <p style="text-align:center;margin:0 0 20px">
        <a href="${lien}"><img src="${IMAGE_VIDEO}" alt="Voir la vidéo de Cyrille" width="280" height="311" style="display:inline-block;border:0;border-radius:12px"></a>
      </p>
      <p>Commencez par l'<strong>audit gratuit</strong> : votre métier, votre ville, et vous voyez tout de suite combien de contacts vous pouvez espérer pour 150 € HT.</p>
      <p style="text-align:center;margin:24px 0">
        <a href="${lien}" style="background:#1a7a4c;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold">Faire mon audit gratuit</a>
      </p>
      <p>Une question ? Appelez-moi au <strong>06 45 68 83 94</strong>.</p>
      <table cellpadding="0" cellspacing="0" border="0" style="margin:18px 0">
        <tr>
          <td style="padding-right:14px;vertical-align:middle">
            <img src="${PHOTO_CYRILLE}" alt="Cyrille Bon" width="72" height="88" style="display:block;border-radius:8px">
          </td>
          <td style="vertical-align:middle">
            <strong style="font-size:16px">Cyrille Bon</strong><br>
            <span style="color:#555">Fondateur de Skyeco</span>
          </td>
        </tr>
      </table>
      <p style="color:#777;font-size:13px">Vous ne voulez plus de mail de ma part ? Répondez STOP.</p>
    </div>`;

  return {
    from: EXPEDITEUR,
    to: [c.email],
    // Les réponses (dont les STOP) arrivent dans la boîte RMS
    reply_to: EMAIL_RMS,
    headers: { 'List-Unsubscribe': `<mailto:${EMAIL_RMS}?subject=STOP>` },
    subject: sujet,
    text: texte,
    html,
  };
}

async function envoyerRecap(resultats) {
  try {
    // Suivi depuis le texte « audit gratuit » (23/12/2026)
    const DEBUT = '2026-12-23T00:00:00Z';
    const compter = async (q) => { const { count, error } = await q; return error ? '?' : count; };
    const [envois, visites, audits] = await Promise.all([
      compter(supabase.from('prospection_envois').select('id', { count: 'exact', head: true }).eq('campagne', CAMPAGNE).gte('envoye_le', DEBUT)),
      compter(supabase.from('prospection_envois').select('id', { count: 'exact', head: true }).eq('campagne', CAMPAGNE).gte('envoye_le', DEBUT).not('clic_le', 'is', null)),
      compter(supabase.from('audits_artisans').select('id', { count: 'exact', head: true }).eq('source', 'mail').gte('created_at', DEBUT)),
    ]);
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
        text: `Campagne email Skyeco artisans (prospects_paysagiste) :\n\n${resultats.envoyes} envoyés\n${resultats.erreurs} erreurs\n${resultats.eligibles} éligibles traités au total.\n\nDepuis le mail « audit gratuit » (23 décembre) :\n${envois} mails envoyés\n${visites} artisans ont ouvert la page\n${audits} audits faits depuis le mail`,
      }),
    });
  } catch (e) {
    console.error('Erreur envoi récap Skyeco artisans:', e.message);
  }
}
