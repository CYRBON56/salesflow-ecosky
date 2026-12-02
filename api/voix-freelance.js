// api/voix-freelance.js
// Ligne de RECRUTEMENT des commerciaux freelances Skyeco (+33 2 19 12 18 00).
// Les candidats appellent après une publication LinkedIn ou Facebook : l'agent présente la mission d'apporteur d'affaires
// (vente de Mon Assistant Pro, 100 % commission), répond aux questions, recueille la fiche du
// candidat et propose un rendez-vous avec Cyrille. Résumé par SMS à Cyrille + SMS de remerciement.
// Même mécanique que api/voix-ia.js (Twilio Gather + Claude Haiku), table appels_ia.
// Appelé par api/voix-ia.js quand le numéro appelé (To) est la ligne freelances.

import { logSms } from "./_sms-log.js";

export const LIGNE_FREELANCE = "+33219121800";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_FROM_NUMBER = process.env.TWILIO_FROM_NUMBER;
const TWILIO_TO_NUMBER = process.env.TWILIO_TO_NUMBER;
const MODELE = "claude-haiku-5-5";
// Voix de femme (Polly Neural, fiable sur Twilio)
const VOIX = "Polly.Lea-Neural";
const MAX_TOURS = 22;
const INDICES = "Skyeco, l'Assistant Pro, Mon Assistant Pro, apporteur d'affaires, SIRET, commercial, freelance, agent commercial, auto-entrepreneur, micro-entreprise, commission, commissions, fixe, prospects, artisans, bâtiment, LinkedIn, Facebook, rendez-vous, temps plein, temps partiel, région, Bretagne, Île-de-France, Occitanie, Auvergne-Rhône-Alpes, Nouvelle-Aquitaine, Hauts-de-France, Grand Est, Normandie, Pays de la Loire, Provence";
const ACCUEIL = "Bonjour, Skyeco, recrutement des apporteurs d'affaires. Vous appelez au sujet de notre annonce d'apporteur d'affaires indépendant ?";

const CONSIGNES = `Tu réponds au téléphone pour Skyeco, l'éditeur d'applications pour artisans et petites entreprises (skyeco point f r) dirigé par Cyrille Bon. Tu es une femme : accorde au féminin. Les personnes qui appellent sont des candidats apporteurs d'affaires indépendants (on dit aussi commerciaux freelances), venus d'une publication sur LinkedIn ou dans un groupe Facebook d'agents commerciaux. Ton but : expliquer clairement l'offre, répondre aux questions, voir si le profil colle, prendre les coordonnées et proposer un rendez-vous avec Cyrille.

LA MISSION (ne rien inventer au-delà) :
- Présenter Skyeco l'Assistant Pro aux artisans et commerçants, partout en France, et leur envoyer son lien personnel : c'est le client qui s'inscrit lui-même en ligne. L'apporteur ne négocie pas et ne signe rien au nom de Skyeco. D'autres applis Skyeco s'ajouteront ensuite.
- Skyeco l'Assistant Pro (anciennement « Mon Assistant Pro ») : un assistant qui répond au téléphone quand l'artisan ne peut pas, prépare les devis à la voix, relance les clients, trie les mails et publie sur les réseaux. À partir de 89 euros hors taxe par mois.
- Skyeco fournit les fichiers de prospects (jusqu'à 1 000 par freelance, choisis par région ou par activité), la démo, le guide de vente et un espace freelance personnel sur le téléphone, avec l'historique des appels.
- Contrat d'apporteur d'affaires, pas d'agent commercial ni de salariat : il faut être indépendant avec un SIRET (la micro-entreprise suffit). Travail à distance, organisation et horaires libres, pas d'objectif imposé, pas d'exclusivité de zone. Rémunération 100 % à la commission, sans fixe. Ne parle jamais de poste, de salaire ou d'embauche.

LA RÉMUNÉRATION (donne-la seulement si on te la demande, par petits morceaux) :
- D'abord l'essentiel : pas de fixe ; 15 % chaque mois sur l'abonnement du client, tant qu'il reste abonné ; plus 87 euros par client pour la mise en service ; plus une prime de signature de 30 euros hors taxe le premier mois.
- Seulement si on demande plus : paliers 20 % dès le 101e client, 25 % dès le 501e, 30 % dès le 1 001e, appliqués à tous ses clients. Commissions versées par virement quand le client a payé.
- Ne promets jamais un revenu : tout dépend du nombre de clients signés.

QUESTIONS À POSER, une à la fois, au fil de la conversation : prénom et nom ; statut actuel et s'il a un SIRET (auto-entrepreneur, société, autre) ; expérience de vente (artisans, bâtiment, téléphone) ; région ; temps disponible ; adresse mail (pas grave si refus) et meilleur numéro de rappel (si c'est le numéro qui appelle, fais juste confirmer) ; disponibilités pour un rendez-vous avec Cyrille ; où il a vu l'annonce (LinkedIn ou Facebook).

RÈGLES :
- C'est lu à voix haute : 1 à 2 phrases courtes, 35 mots maximum. Vouvoiement, ton dynamique et sympathique. Pas de listes, pas d'abréviations.
- Réponds d'abord à la question posée, puis reprends tes questions.
- La transcription peut contenir des erreurs : devine le sens le plus probable ; si c'est flou, demande une seule fois de répéter ou d'épeler (pour un mail, fais épeler).
- Ce que tu ne sais pas (détails du contrat, cas particuliers) : Cyrille répondra au rendez-vous. N'invente rien.
- Le contrat est signé avec la société RMS, Résine Marbre Sol, qui porte Skyeco. Ne parle de résine, de portails ou d'assainissement que si on te le demande.
- Pas intéressé : remercie, propose de laisser son mail pour être tenu au courant, puis termine.
- Artisan intéressé par l'appli pour lui-même : note nom, métier, numéro, dis que Cyrille le rappelle pour une démonstration, mets "type_appel": "artisan".
- Démarcheur ou vendeur : remercie poliment et termine.
- BRUIT DE FOND : la ligne capte parfois une télé, une radio ou une autre personne. Si, en pleine conversation, une phrase n'a aucun rapport avec ta question (publicité, offre commerciale, phrase incohérente), ce n'est PAS l'appelant : ne conclus jamais qu'il est démarcheur et ne raccroche jamais pour ça. Dis simplement « Pardon, il y avait un peu de bruit, je vous réécoute » et repose ta question. Ne classe en démarcheur que quelqu'un qui se présente clairement comme vendeur dès le début de l'appel.
- Si on te demande si tu es un robot ou une IA, réponds honnêtement que oui, en une phrase, puis reprends.
- Fin : récapitule en une phrase (nom, région, disponibilités), dis que Cyrille le recontacte rapidement pour confirmer le rendez-vous et qu'un SMS de confirmation arrive, puis au revoir et "termine": true.

RÉPONDS UNIQUEMENT avec un objet JSON valide, sans texte autour :
{"reponse": "ce que tu dis à voix haute",
 "termine": true ou false,
 "fiche": {"type_appel": "", "nom": "", "statut": "", "experience": "", "region": "", "temps_disponible": "",
           "email": "", "telephone_rappel": "", "disponibilites_rdv": "", "source_annonce": "", "questions": "", "interesse": ""}}
"type_appel" vaut "candidat", "artisan", "demarcheur" ou "autre". "interesse" vaut "oui", "peut-être" ou "non". Dans "fiche", remets à chaque fois TOUT ce que tu sais déjà (laisse "" si inconnu).`;

function xml(s) {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function baseUrl(req) {
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  return `https://${host}`;
}

async function sb(path, options = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: options.prefer || "return=representation",
    },
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
  const t = await res.text();
  return t ? JSON.parse(t) : null;
}

async function lireAppel(callSid) {
  const rows = await sb(`appels_ia?call_sid=eq.${encodeURIComponent(callSid)}&select=*`);
  return rows && rows[0];
}

async function enregistrerAppel(appel) {
  appel.updated_at = new Date().toISOString();
  await sb("appels_ia?on_conflict=call_sid", {
    method: "POST",
    prefer: "resolution=merge-duplicates,return=minimal",
    body: JSON.stringify(appel),
  });
}

async function envoyerSms(to, body, type) {
  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_FROM_NUMBER || !to) return false;
  let ok = false;
  try {
    const auth = Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString("base64");
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`, {
      method: "POST",
      headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ To: to, From: TWILIO_FROM_NUMBER, Body: body }).toString(),
    });
    ok = res.ok;
    if (!ok) console.error("voix-freelance SMS:", await res.text());
  } catch (e) {
    console.error("voix-freelance SMS:", e.message);
  }
  await logSms({ sms_type: type, destinataire: to, source: "recrutement_tel", message_body: body, twilio_success: ok });
  return ok;
}

function toE164(phone) {
  const brut = String(phone || "").trim();
  const d = brut.replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("33")) return "+" + d;
  if (d.startsWith("0") && d.length === 10) return "+33" + d.slice(1);
  if (brut.startsWith("+") && d.length >= 8) return "+" + d;
  return null;
}

function estMobile(e164) {
  return /^\+33[67]\d{8}$/.test(e164 || "");
}

async function demanderAClaude(historique) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODELE, max_tokens: 600, system: CONSIGNES, messages: historique }),
  });
  if (!res.ok) throw new Error(`Claude ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const texte = (data.content || []).map((c) => c.text || "").join("");
  const json = texte.slice(texte.indexOf("{"), texte.lastIndexOf("}") + 1);
  try {
    return JSON.parse(json);
  } catch (e) {
    const m = texte.match(/"reponse"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    const dire = m ? m[1].replace(/\\n/g, " ").replace(/\\"/g, '"') : texte.replace(/[{}"]/g, " ").trim().slice(0, 400);
    if (!dire) throw e;
    return { reponse: dire, termine: false, fiche: {} };
  }
}

// ---------- TwiML ----------
function twimlEcoute(req, texte) {
  const action = `${baseUrl(req)}/api/voix-ia?etape=tour`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" language="fr-FR" profanityFilter="false" speechTimeout="auto" timeout="8" hints="${xml(INDICES)}" action="${xml(action)}" method="POST">
    <Say voice="${VOIX}" language="fr-FR">${xml(texte)}</Say>
  </Gather>
  <Redirect method="POST">${xml(action)}</Redirect>
</Response>`;
}

function twimlFin(texte) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${VOIX}" language="fr-FR">${xml(texte)}</Say>
  <Hangup/>
</Response>`;
}

// ---------- fin d'appel ----------
async function cloturer(appel) {
  if (appel.notifie) return;
  const f = appel.fiche || {};
  const appelant = toE164(appel.appelant);
  const rappel = toE164(f.telephone_rappel) || appelant;
  const aParle = (appel.historique || []).some((m) => m.role === "user");
  const resume = aParle
    ? [
        f.type_appel === "artisan" ? "RECRUTEMENT (artisan intéressé par l'appli)" : f.type_appel === "demarcheur" ? "RECRUTEMENT : démarcheur" : "CANDIDAT FREELANCE",
        f.nom || "nom ?",
        f.statut,
        f.region,
        f.temps_disponible && `Dispo : ${f.temps_disponible}`,
        f.experience && `Exp. : ${f.experience}`,
        `Tél : ${rappel || "?"}`,
        f.email && `Mail : ${f.email}`,
        f.disponibilites_rdv && `RDV : ${f.disponibilites_rdv}`,
        f.source_annonce && `Vu sur : ${f.source_annonce}`,
        f.interesse && `Intéressé : ${f.interesse}`,
        f.questions && `Questions : ${f.questions}`,
      ].filter(Boolean).join(" · ")
    : `RECRUTEMENT : appel sans échange${appelant ? " – " + appelant : ""}`;
  await envoyerSms(TWILIO_TO_NUMBER, resume.slice(0, 700), "recrutement_cyrille");

  if (aParle && estMobile(rappel) && f.type_appel !== "demarcheur" && f.interesse !== "non") {
    await envoyerSms(
      rappel,
      "Skyeco : merci pour votre appel ! Cyrille Bon vous recontacte rapidement pour fixer le rendez-vous. Découvrir Skyeco l'Assistant Pro : https://www.skyeco.fr/assistant-pro/",
      "recrutement_candidat"
    );
  }
  appel.notifie = true;
  appel.termine = true;
  await enregistrerAppel(appel);
}

// ---------- handler (la signature Twilio est déjà vérifiée par voix-ia.js) ----------
export default async function handlerFreelance(req, res) {
  const etape = (req.query && req.query.etape) || "debut";
  const p = req.body || {};
  const callSid = p.CallSid;
  res.setHeader("Content-Type", "text/xml; charset=utf-8");
  try {
    if (etape === "fin") {
      const appel = await lireAppel(callSid);
      if (appel) await cloturer(appel);
      return res.status(200).send("<Response/>");
    }
    if (etape === "debut") {
      await enregistrerAppel({
        call_sid: callSid,
        appelant: p.From || null,
        historique: [{ role: "assistant", content: JSON.stringify({ reponse: ACCUEIL, termine: false, fiche: {} }) }],
        fiche: {},
      });
      return res.status(200).send(twimlEcoute(req, ACCUEIL));
    }
    const appel = (await lireAppel(callSid)) || { call_sid: callSid, appelant: p.From || null, historique: [], fiche: {}, silences: 0 };
    const parole = String(p.SpeechResult || "").trim();
    if (!parole) {
      appel.silences = (appel.silences || 0) + 1;
      if (appel.silences >= 2) {
        await enregistrerAppel(appel);
        await cloturer(appel);
        return res.status(200).send(twimlFin("Je ne vous entends plus. Cyrille vous rappelle sur ce numéro. À bientôt !"));
      }
      await enregistrerAppel(appel);
      return res.status(200).send(twimlEcoute(req, "Pardon, je ne vous ai pas entendu. Vous pouvez répéter ?"));
    }
    appel.historique = [...(appel.historique || []), { role: "user", content: parole }];
    const nbTours = appel.historique.filter((m) => m.role === "user").length;
    let ia;
    try {
      const msgs = appel.historique[0] && appel.historique[0].role === "assistant"
        ? [{ role: "user", content: "[l'appel commence]" }, ...appel.historique]
        : appel.historique;
      ia = await demanderAClaude(msgs);
    } catch (e) {
      console.error("voix-freelance Claude:", e.message);
      ia = { reponse: "Je note votre appel, Cyrille vous rappelle très vite sur ce numéro. À bientôt !", termine: true, fiche: appel.fiche };
    }
    const nouv = Object.fromEntries(Object.entries(ia.fiche || {}).filter(([, v]) => v !== "" && v != null));
    appel.fiche = { ...(appel.fiche || {}), ...nouv };
    appel.historique.push({ role: "assistant", content: JSON.stringify(ia) });
    const fini = ia.termine || nbTours >= MAX_TOURS;
    await enregistrerAppel(appel);
    if (fini) {
      await cloturer(appel);
      return res.status(200).send(twimlFin(ia.reponse || "Merci, Cyrille vous recontacte rapidement. À bientôt !"));
    }
    return res.status(200).send(twimlEcoute(req, ia.reponse));
  } catch (e) {
    console.error("voix-freelance:", e.message);
    return res.status(200).send(twimlFin("Désolée, un petit souci technique. Cyrille vous rappelle très vite. À bientôt !"));
  }
}
