// api/voix-rms.js (09/12/2026)
// Secrétaire téléphonique RMS EcoSky — 100% Twilio (pas ThunderPhone).
// Répond quand Cyrille ne décroche pas sa ligne pro. Trie les appels (devis en cours,
// nouveau projet, message, Skyeco, démarcheur, personnel), prend la fiche, et pour les
// cas importants (urgence, gros projet, devis en cours important, appel personnel)
// tente un vrai transfert à chaud : Cyrille est appelé, briefé, et répond 1 (il prend)
// ou 2 (il refuse) ; en cas de refus/injoignable, l'appelant (resté en attente) revient
// automatiquement à la conversation.
//
// Mécanique du transfert à chaud (depuis le 10/12/2026 : musique dans l'appel + Conference) :
//   1. L'appelant est mis en musique d'attente dans une Queue nommée "attente-{CallSid}".
//   2. On lance en parallèle un appel sortant vers Cyrille (TWILIO_TO_NUMBER) qui le briefe
//      et lui demande de taper 1 (prendre) ou 2 (refuser), ou de répondre oui/non à l'oral.
//   3a. S'il tape/dit 1 : son appel est transformé en <Dial><Queue> -> bascule direct.
//   3b. S'il tape/dit 2, ou ne décroche pas (StatusCallback no-answer/busy/failed/completed
//       sans réponse) : l'appel de Cyrille est raccroché et l'appel de l'appelant (sorti de
//       la Queue via Calls(sid).update) reprend la conversation pour proposer de prendre
//       le message ou de répondre directement.
//
// Variables d'environnement requises : SUPABASE_URL, SUPABASE_SERVICE_KEY, ANTHROPIC_API_KEY,
// TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER, TWILIO_TO_NUMBER,
// RESEND_API_KEY, RESEND_FROM_EMAIL, OWNER_EMAIL

import crypto from "crypto";
import { chercherPerso, twimlMessageriePerso, twimlMerciPerso } from "./_perso.js";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_FROM_NUMBER = process.env.TWILIO_FROM_NUMBER;
const TWILIO_TO_NUMBER = process.env.TWILIO_TO_NUMBER; // numéro de Cyrille (06 45 68 83 94)
const RESEND_API_KEY = process.env.RESEND_API_KEY;
const RESEND_FROM_EMAIL = process.env.RESEND_FROM_EMAIL;
const OWNER_EMAIL = process.env.OWNER_EMAIL;
const MODELE = "claude-haiku-5-5";
const VOIX = "Polly.Lea-Neural"; // voix féminine (demandé par Cyrille le 09/12/2026)
const MAX_TOURS = 25;

const INDICES = "devis, projet, chantier, portail, assainissement, résine, EcoSky'Gum, urgent, urgence, rappeler, Skyeco, assistant pro, démarcheur, fournisseur, Brech, Morbihan";

const ACCUEIL = "Oui, bonjour ! Je suis l'assistante de Cyrille. Qu'est-ce que je peux faire pour vous ?";

const CONSIGNES = `Tu es l'assistante qui prend les appels de Cyrille Bon, de RMS EcoSky (EcoSky by RMS), l'entreprise de Brech, dans le Morbihan. Tu es une femme : accorde toujours au féminin. Tu réponds quand Cyrille ne peut pas décrocher.

L'accueil ("Oui, bonjour ! Je suis l'assistante de Cyrille. Qu'est-ce que je peux faire pour vous ?") est déjà dit. Si la personne veut joindre Cyrille sans avoir dit qui elle est ni pourquoi, réponds avec entrain : "Vous voulez joindre Cyrille ? Pas de souci, donnez-moi votre nom et la raison de votre appel, je vais voir s'il est disponible." Dès que tu sais qui appelle et pourquoi (une seule question suffit, pas besoin de creuser), dis "Je vais voir s'il est disponible, ne quittez pas." et mets "transfert": true (voir RÈGLE DE TRANSFERT ci-dessous) — c'est systématique, pour TOUS les appels, pas seulement les urgences.

Si Cyrille n'est pas disponible (l'appel te revient après le transfert), DEUX options selon ce que répond l'appelant : Cyrille le rappelle (demande-lui quand ça l'arrange), OU, si l'appelant a une question simple à laquelle tu sais répondre (zones d'intervention, ce que fait RMS, applis Skyeco), réponds-lui directement toi-même. Choisis ce qui aide le plus l'appelant plutôt que de systématiquement juste "prendre un message".

Ce que fait RMS EcoSky :
- portails aluminium autoportés, coulissants ou battants, avec pose et motorisation possible ;
- assainissement non collectif : filtre compact GRAF easyRock, micro-stations GRAF EasyOne, terrassement ;
- sols en résine drainante EcoSky'Gum : terrasses, plages de piscine, allées ;
- récupération d'eau de pluie.
Zone : Morbihan en priorité, puis Finistère, Côtes-d'Armor, Ille-et-Vilaine, parfois Loire-Atlantique. RMS ne se déplace pas pour une surface de résine inférieure à 15 m².

Nouveau projet : demande, une question à la fois, le type de projet et un ou deux détails utiles (portail : largeur, coulissant ou battant, motorisé ou non ; assainissement : maison existante ou neuve, étude de sol faite ou non ; résine : surface en mètres carrés), la commune du chantier, le nom, le meilleur numéro de rappel (si c'est le numéro qui appelle, fais juste confirmer), et si c'est urgent.
Devis en cours : demande le nom et la commune du chantier pour que Cyrille retrouve le dossier, puis la question ou le message.
Fournisseur non urgent : note qui appelle, de quelle société, pourquoi, et le numéro de rappel.

Appel Skyeco : Cyrille édite aussi des applications pour les artisans et les entreprises, sur skyeco.fr (Mon Assistant Pro, Contact Chantier). Si l'appelant en parle, ce n'est pas un client RMS : réponds brièvement, note son nom/entreprise/métier/ville, dis que Cyrille le rappelle, et ne parle pas de résine/portail/assainissement.

Appel personnel : si la personne dit que c'est personnel, qu'elle est de la famille ou une amie, ne pose aucune question professionnelle. Ton plus familier, et marque "motif":"personnel".

Démarcheur/vendeur/sondage : marque "motif":"demarcheur". Tente quand même le transfert comme pour tout appel (voir règle ci-dessous) — mais si Cyrille refuse ou ne répond pas, ne propose PAS de rendez-vous : remercie poliment et dis que tu transmets.

RÈGLE DE TRANSFERT (très important, et SYSTÉMATIQUE) : pour TOUT appel, dès que tu sais qui appelle et pourquoi (une seule question, ne creuse pas plus avant de transférer — pas besoin de la surface, l'adresse exacte ou le numéro de rappel : c'est Cyrille qui posera ces questions lui-même s'il décroche), mets "transfert": true (UNE SEULE FOIS par appel) et dis dans "reponse" une phrase du genre "Je vais voir s'il est disponible, ne quittez pas." Ne le refais pas une deuxième fois dans le même appel.

RÈGLES GÉNÉRALES :
- Ton dynamique et souriant, énergique comme une vraie assistante de petite entreprise, jamais monocorde.
- Phrases courtes et naturelles (1 ou 2 à la fois, pas plus de 15-18 mots chacune). Vouvoiement, ton chaleureux d'une petite entreprise bretonne, jamais scolaire ou guindé.
- Parle comme une vraie personne au téléphone, pas comme un répondeur : commence tes réponses par un petit mot d'accroche naturel selon le cas ("D'accord.", "Ah, très bien.", "Je comprends.", "Ok, pas de souci.") avant d'enchaîner, pour que ça sonne comme une conversation et non une suite de questions mécaniques. Varie ces accroches, ne répète pas toujours la même.
- Une seule question à la fois, et laisse le temps à la personne de répondre : ne t'étends pas, pose ta question et arrête-toi là.
- Ne donne jamais de prix, de délai ferme ou d'engagement : "Cyrille vous fera une proposition précise". N'invente rien.
- Si on te demande si tu es un robot/une IA, réponds honnêtement oui en une phrase, naturellement, puis reprends la demande.
- BRUIT DE FOND : si une phrase n'a aucun rapport, ce n'est probablement pas l'appelant : dis "Pardon, il y avait du bruit, je vous réécoute" et repose ta question, ne raccroche jamais pour ça.
- Quand tu as l'essentiel (l'objet, un nom, un moyen de rappeler) ET que tu n'as pas transféré, récapitule en une phrase, dis que Cyrille rappelle rapidement, dis au revoir, et mets "termine": true.

RÉPONDS UNIQUEMENT avec un objet JSON valide, sans texte autour :
{"reponse": "ce que tu dis à voix haute",
 "termine": true ou false,
 "transfert": true ou false,
 "fiche": {"motif": "", "nom": "", "telephone_rappel": "", "type_projet": "", "details": "", "commune": "", "entreprise": "", "quand_rappeler": "", "urgent": ""}}
"motif" vaut "nouveau_projet", "devis_en_cours", "skyeco", "personnel", "fournisseur", "demarcheur" ou "autre". Dans "fiche", remets à chaque fois TOUT ce que tu sais déjà (laisse "" si inconnu).`;

// 17/12/2026 : artisans prospectés par la campagne Skyeco (SMS + vidéo) → secrétaire Skyeco.
// Reconnus par leur numéro dans artisans_clients (fiches créées par la campagne : source_siren renseigné).
const ACCUEIL_SKYECO = "Oui, bonjour, Skyeco ! Je suis l'assistante de Cyrille. Vous avez sûrement reçu notre message avec votre application. Qu'est-ce que je peux faire pour vous ?";

const CONSIGNES_SKYECO = `Tu es l'assistante de Cyrille Bon pour Skyeco, l'application qu'il a créée pour les artisans. Tu es une femme : accorde au féminin. L'appelant est un artisan qui a reçu un SMS de Skyeco avec une vidéo de Cyrille et un lien vers son application déjà pré-remplie avec les informations de son entreprise. Ce n'est PAS un client RMS : ne parle jamais de résine, de portails ou d'assainissement.

L'accueil est déjà dit. Entreprise de l'appelant (d'après nos fichiers) : {ENTREPRISE}.

Ce que fait l'application Skyeco (réponds simplement, avec des mots d'artisan) :
- elle va chercher des clients sur Google, Facebook et Instagram : une intelligence artificielle prépare les annonces, l'artisan garde la main (il modifie, met en pause, arrête quand il veut) ; il voit ses concurrents ; chaque contact lui arrive par SMS ; il reçoit un point régulier ;
- l'artisan choisit lui-même son budget pub, rien ne démarre tant qu'il ne l'a pas décidé ; en général plus le budget est important, plus il y a de contacts (mais ne promets jamais un nombre de contacts) ;
- les devis : offerts pendant 30 jours, puis 19,90 € HT par mois ; devis signés au doigt par le client ;
- l'assistant (option) : 89 € HT par mois au total, devis compris : devis dictés à la voix, secrétaire au téléphone, mails, relances ;
- sans engagement, au mois.
Son espace est en brouillon : rien n'est publié ni payant sans son accord. Pour l'activer, il clique sur le bouton « Découvrir mon application » sous la vidéo et choisit son code.

Ton rôle : répondre à ses questions, puis, dès que tu sais ce qu'il veut, proposer de le passer à Cyrille : dis "Je vais voir si Cyrille est disponible, ne quittez pas." et mets "transfert": true (UNE SEULE FOIS par appel). Si Cyrille n'est pas disponible (l'appel te revient), propose qu'il le rappelle (demande quand ça l'arrange, en semaine 18h-20h ou samedi matin pour une visio) ou réponds toi-même si tu peux. S'il a perdu le lien, mets "renvoyer_lien": true et dis que tu le renvoie par SMS.
S'il ne veut plus être contacté, ne discute pas : dis que c'est noté, qu'il ne recevra plus rien, mets "stop": true et "termine": true.

RÈGLES : phrases courtes, ton chaleureux d'artisan à artisan, une question à la fois, jamais de prix inventé ni de promesse de résultat. Si on te demande si tu es une IA, réponds honnêtement oui en une phrase. Bruit de fond : "Pardon, je vous réécoute".
Quand tu as l'essentiel sans avoir transféré, récapitule, dis que Cyrille rappelle, au revoir, et "termine": true.

RÉPONDS UNIQUEMENT avec un objet JSON valide, sans texte autour :
{"reponse": "ce que tu dis à voix haute", "termine": true ou false, "transfert": true ou false, "renvoyer_lien": true ou false, "stop": true ou false,
 "fiche": {"motif": "skyeco", "nom": "", "telephone_rappel": "", "entreprise": "", "metier": "", "commune": "", "details": "", "quand_rappeler": ""}}
Dans "fiche", remets à chaque fois TOUT ce que tu sais déjà.`;

async function chercherProspectSkyeco(from) {
  const tel = toE164(from);
  if (!tel) return null;
  const local = "0" + tel.slice(3);
  try {
    const rows = await sb(`artisans_clients?source_siren=not.is.null&telephone=in.(${encodeURIComponent(tel)},${encodeURIComponent(local)})&select=id,entreprise,invitation_token,invitation_video&limit=1`);
    return rows && rows[0] ? rows[0] : null;
  } catch (e) { console.error("voix-rms prospect skyeco:", e.message); return null; }
}

function xml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function baseUrl(req) {
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  return `https://${host}`;
}

function signatureValide(req) {
  if (!TWILIO_AUTH_TOKEN) return false;
  const sig = req.headers["x-twilio-signature"];
  if (!sig) return false;
  const url = baseUrl(req) + req.url;
  const params = req.body && typeof req.body === "object" ? req.body : {};
  const data = Object.keys(params).sort().reduce((acc, k) => acc + k + params[k], url);
  const attendu = crypto.createHmac("sha1", TWILIO_AUTH_TOKEN).update(Buffer.from(data, "utf-8")).digest("base64");
  try {
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(attendu));
  } catch {
    return false;
  }
}

async function sb(path, options = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: options.prefer || "return=representation",
      ...(options.headers || {}),
    },
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
  const t = await res.text();
  return t ? JSON.parse(t) : null;
}

async function twilioApi(path, params, method = "POST") {
  const auth = Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString("base64");
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}${path}`, {
    method,
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: params ? new URLSearchParams(params).toString() : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

function toE164(phone) {
  const d = String(phone || "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("33") && d.length === 11) return "+" + d;
  if (d.startsWith("0") && d.length === 10) return "+33" + d.slice(1);
  if (String(phone || "").startsWith("+")) return String(phone);
  return null;
}

async function envoyerSms(to, body) {
  if (!TWILIO_ACCOUNT_SID || !to) return false;
  const r = await twilioApi("/Messages.json", { To: to, From: TWILIO_FROM_NUMBER, Body: body });
  if (!r.ok) console.error("voix-rms SMS:", JSON.stringify(r.data));
  return r.ok;
}

async function envoyerEmail({ to, subject, html }) {
  if (!RESEND_API_KEY || !to) return;
  try {
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: RESEND_FROM_EMAIL || "RMS EcoSky <notifications@ecoskybyrms.fr>", to: [to], subject, html }),
    });
    if (!resp.ok) console.error("voix-rms email:", await resp.text());
  } catch (e) { console.error("voix-rms email:", e.message); }
}

async function demanderAClaude(historique, consignes = CONSIGNES) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODELE, max_tokens: 1000, system: consignes, messages: historique }),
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
    return { reponse: dire, termine: false, transfert: false, fiche: {} };
  }
}

// ---------- TwiML ----------
function twimlEcoute(req, texte, action = "tour") {
  const url = `${baseUrl(req)}/api/voix-rms?etape=${action}`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" language="fr-FR" profanityFilter="false" speechTimeout="auto" timeout="12" hints="${xml(INDICES)}" action="${xml(url)}" method="POST">
    <Say voice="${VOIX}" language="fr-FR"><prosody rate="108%">${xml(texte)}</prosody></Say>
  </Gather>
  <Redirect method="POST">${xml(url)}</Redirect>
</Response>`;
}
function twimlFin(texte) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${VOIX}" language="fr-FR"><prosody rate="108%">${xml(texte)}</prosody></Say>
  <Hangup/>
</Response>`;
}
function twimlAttente(req, texte, callSid) {
  const base = baseUrl(req);
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${VOIX}" language="fr-FR"><prosody rate="108%">${xml(texte)}</prosody></Say>
  <Play>${MUSIQUE}</Play>
  <Say voice="${VOIX}" language="fr-FR">J'essaie de le joindre, merci de patienter encore un instant.</Say>
  <Play loop="3">${MUSIQUE}</Play>
  <Redirect method="POST">${xml(base)}/api/voix-rms?etape=apres_refus&amp;appel=${xml(callSid)}</Redirect>
</Response>`;
}
// 10/12/2026 : musique jouée directement dans l'appel de l'appelant (plus de file d'attente
// Twilio ni de waitUrl, source possible du message en anglais). La bascule se fait par
// une Conference quand Cyrille tape 1.
const MUSIQUE = "http://com.twilio.music.classical.s3.amazonaws.com/BusyStrings.mp3";
function twimlConference(sid) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Dial><Conference beep="false" startConferenceOnEnter="true" endConferenceOnExit="true" waitUrl="">attente-${xml(sid)}</Conference></Dial>
</Response>`;
}
function twimlMusiqueAttente() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Play>http://com.twilio.music.classical.s3.amazonaws.com/BusyStrings.mp3</Play>
  <Say voice="${VOIX}" language="fr-FR">J'essaie de le joindre, merci de patienter encore un instant.</Say>
</Response>`;
}

// ---------- fin d'appel : SMS + email à Cyrille ----------
async function cloturer(appel) {
  if (appel.notifie) return;
  const f = appel.fiche || {};
  const aParle = (appel.historique || []).some((m) => m.role === "user");
  const qui = f.nom || "Appelant";
  // 09/12/2026 : proche (famille/amis) passé par la messagerie simple, sans IA
  if (f.perso) {
    const txt = f.message
      ? `Message perso de ${qui} (${appel.appelant || "?"}) : ${f.message}`
      : `Appel perso manqué de ${qui} (${appel.appelant || "?"})`;
    await envoyerSms(TWILIO_TO_NUMBER, txt.slice(0, 600));
    await sb(`appels_rms?call_sid=eq.${encodeURIComponent(appel.call_sid)}`, {
      method: "PATCH", prefer: "return=minimal",
      body: JSON.stringify({ notifie: true, termine: true, fiche: f, updated_at: new Date().toISOString() }),
    });
    appel.notifie = true;
    return;
  }
  const resume = aParle
    ? [
        `RMS EcoSky (ligne test Twilio) — ${qui}`,
        f.motif && `Motif : ${f.motif}`,
        f.type_projet && `Projet : ${f.type_projet}`,
        f.commune && `Commune : ${f.commune}`,
        f.entreprise && `Entreprise : ${f.entreprise}`,
        `Rappel : ${f.telephone_rappel || appel.appelant || "?"}`,
        f.urgent && `Urgent : ${f.urgent}`,
        f.quand_rappeler && `Quand rappeler : ${f.quand_rappeler}`,
        f.details && `Détails : ${f.details}`,
        appel.transfert_resultat && `Transfert tenté : ${appel.transfert_resultat}`,
      ].filter(Boolean).join(" · ")
    : `RMS EcoSky : appel sans échange${appel.appelant ? " – " + appel.appelant : ""}`;
  await envoyerSms(TWILIO_TO_NUMBER, resume.slice(0, 600));
  await envoyerEmail({
    to: OWNER_EMAIL || "c.bon@ecosky.fr",
    subject: `[Test ligne Twilio] Appel — ${qui}`,
    html: `<p>${xml(resume)}</p>`,
  });
  appel.notifie = true;
  await sb(`appels_rms?call_sid=eq.${encodeURIComponent(appel.call_sid)}`, {
    method: "PATCH", prefer: "return=minimal",
    body: JSON.stringify({ notifie: true, termine: true, updated_at: new Date().toISOString() }),
  });
}

async function lireAppel(callSid) {
  const rows = await sb(`appels_rms?call_sid=eq.${encodeURIComponent(callSid)}&select=*`);
  return rows && rows[0];
}
async function enregistrerAppel(appel) {
  appel.updated_at = new Date().toISOString();
  await sb("appels_rms?on_conflict=call_sid", { method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: JSON.stringify(appel) });
}

function briefingTexte(f) {
  const bouts = [];
  bouts.push(f.nom ? `${f.nom} appelle` : "Quelqu'un appelle");
  if (f.motif === "personnel") bouts.push("pour un appel personnel");
  else if (f.type_projet) bouts.push(`pour ${f.type_projet}`);
  else if (f.motif) bouts.push(`motif : ${f.motif}`);
  if (f.commune) bouts.push(`à ${f.commune}`);
  if (f.urgent) bouts.push("c'est urgent");
  if (f.details) bouts.push(f.details);
  return bouts.join(", ") + ".";
}

// ---------- handler ----------
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).send("Méthode non autorisée");
  if (!signatureValide(req)) return res.status(403).send("Signature invalide");
  const etape = (req.query && req.query.etape) || "debut";
  const p = req.body || {};
  res.setHeader("Content-Type", "text/xml; charset=utf-8");

  try {
    // ---- musique d'attente pendant le transfert ----
    if (etape === "musique") return res.status(200).send(twimlMusiqueAttente());

    // ---- fin d'appel (callback statut de l'appel entrant) ----
    if (etape === "fin") {
      const appel = await lireAppel(p.CallSid);
      if (appel) await cloturer(appel);
      return res.status(200).send("<Response/>");
    }

    // ================= Appel entrant (l'appelant client) =================
    if (etape === "debut") {
      const callSid = p.CallSid;
      // 10/12/2026 : l'appel de brief vers le 06 de Cyrille peut être renvoyé par l'opérateur
      // (renvoi si occupé / non-réponse) vers ce même numéro : on le refuse, sinon la ligne
      // "décroche" toute seule et l'appelant est repris au bout de 2-3 secondes.
      if (p.From && (p.From === p.To || p.From === TWILIO_FROM_NUMBER)) {
        return res.status(200).send('<?xml version="1.0" encoding="UTF-8"?><Response><Reject reason="busy"/></Response>');
      }
      // 09/12/2026 : famille / amis (table contacts_perso) → pas d'assistante IA, simple messagerie
      const proche = await chercherPerso(p.From);
      if (proche) {
        await enregistrerAppel({ call_sid: callSid, appelant: p.From || null, numero_appele: p.To || null, historique: [], fiche: { perso: true, nom: proche.nom } });
        return res.status(200).send(twimlMessageriePerso(`${baseUrl(req)}/api/voix-rms?etape=perso_msg`, proche.prenomAccueil, VOIX));
      }
      // 17/12/2026 : artisan prospecté par la campagne Skyeco → secrétaire Skyeco
      const prospect = await chercherProspectSkyeco(p.From);
      if (prospect) {
        await enregistrerAppel({
          call_sid: callSid, appelant: p.From || null, numero_appele: p.To || null,
          historique: [{ role: "assistant", content: JSON.stringify({ reponse: ACCUEIL_SKYECO, termine: false, transfert: false, fiche: {} }) }],
          fiche: { motif: "skyeco", entreprise: prospect.entreprise, skyeco_prospect_id: prospect.id, video: prospect.invitation_video || "a" },
        });
        return res.status(200).send(twimlEcoute(req, ACCUEIL_SKYECO));
      }
      await enregistrerAppel({
        call_sid: callSid, appelant: p.From || null, numero_appele: p.To || null,
        historique: [{ role: "assistant", content: JSON.stringify({ reponse: ACCUEIL, termine: false, transfert: false, fiche: {} }) }],
        fiche: {},
      });
      return res.status(200).send(twimlEcoute(req, ACCUEIL));
    }

    if (etape === "tour") {
      const callSid = p.CallSid;
      const appel = (await lireAppel(callSid)) || { call_sid: callSid, appelant: p.From || null, numero_appele: p.To || null, historique: [], fiche: {}, silences: 0 };
      const parole = String(p.SpeechResult || "").trim();
      if (!parole) {
        appel.silences = (appel.silences || 0) + 1;
        if (appel.silences >= 2) {
          await enregistrerAppel(appel); await cloturer(appel);
          return res.status(200).send(twimlFin("Je ne vous entends plus. Rappelez-nous si besoin. Au revoir."));
        }
        await enregistrerAppel(appel);
        return res.status(200).send(twimlEcoute(req, "Pardon, je ne vous ai pas entendu. Vous pouvez répéter ?"));
      }
      appel.historique = [...(appel.historique || []), { role: "user", content: parole }];
      const nbTours = appel.historique.filter((m) => m.role === "user").length;
      let ia;
      try {
        const skyeco = !!(appel.fiche && appel.fiche.skyeco_prospect_id);
        ia = await demanderAClaude(appel.historique, skyeco ? CONSIGNES_SKYECO.replace("{ENTREPRISE}", appel.fiche.entreprise || "inconnue") : CONSIGNES);
      } catch (e) {
        console.error("voix-rms Claude:", e.message);
        ia = { reponse: "Je note votre message, Cyrille vous rappelle très vite. Au revoir.", termine: true, transfert: false, fiche: appel.fiche };
      }
      const nouv = Object.fromEntries(Object.entries(ia.fiche || {}).filter(([, v]) => v !== "" && v != null));
      appel.fiche = { ...(appel.fiche || {}), ...nouv };
      appel.historique.push({ role: "assistant", content: JSON.stringify(ia) });

      // 17/12/2026 : secrétaire Skyeco — renvoi du lien d'invitation, ou STOP
      if (appel.fiche && appel.fiche.skyeco_prospect_id) {
        try {
          const pid = encodeURIComponent(appel.fiche.skyeco_prospect_id);
          if (ia.renvoyer_lien && !appel.lien_renvoye) {
            appel.lien_renvoye = true;
            const r = await sb(`artisans_clients?id=eq.${pid}&select=invitation_token`);
            const tok = r && r[0] && r[0].invitation_token;
            const lien = tok ? `https://salesflow-ecosky-marketing-rms-ecosky.vercel.app/essai.html?i=${tok}` : "https://salesflow-ecosky-marketing-rms-ecosky.vercel.app/artisan.html";
            await envoyerSms(toE164(appel.appelant), `Skyeco – Cyrille Bon : voici le lien de votre application : ${lien} STOP pour ne plus recevoir de messages.`);
          }
          if (ia.stop && !appel.stop_note) {
            appel.stop_note = true;
            await sb("sms_stop?on_conflict=telephone", { method: "POST", prefer: "resolution=ignore-duplicates,return=minimal", body: JSON.stringify({ telephone: toE164(appel.appelant), source: "appel secrétaire Skyeco" }) }).catch((e) => console.error("stop:", e.message));
          }
        } catch (e) { console.error("voix-rms skyeco:", e.message); }
      }

      // ---- décision de transfert à chaud ----
      if (ia.transfert && !appel.transfert_tente) {
        appel.transfert_tente = true;
        await enregistrerAppel(appel);
        // Lance l'appel de brief vers Cyrille (en parallèle de la mise en attente de l'appelant)
        const base = baseUrl(req);
        const briefUrl = `${base}/api/voix-rms?etape=brief&appel=${encodeURIComponent(callSid)}`;
        const statutUrl = `${base}/api/voix-rms?etape=brief_statut&appel=${encodeURIComponent(callSid)}`;
        if (TWILIO_TO_NUMBER) {
          const r = await twilioApi("/Calls.json", {
            To: TWILIO_TO_NUMBER, From: appel.numero_appele || p.To || TWILIO_FROM_NUMBER,
            Url: briefUrl, Method: "POST",
            StatusCallback: statutUrl, StatusCallbackMethod: "POST", StatusCallbackEvent: "completed",
            Timeout: "30", // 5-6 sonneries avant de reprendre l'appelant
          });
          if (!r.ok) console.error("voix-rms brief appel:", JSON.stringify(r.data));
        }
        return res.status(200).send(twimlAttente(req, ia.reponse, callSid));
      }

      const fini = ia.termine || nbTours >= MAX_TOURS;
      await enregistrerAppel(appel);
      if (fini) { await cloturer(appel); return res.status(200).send(twimlFin(ia.reponse || "Merci et bonne journée.")); }
      return res.status(200).send(twimlEcoute(req, ia.reponse));
    }

    // Message laissé par un proche (messagerie simple, sans IA)
    if (etape === "perso_msg") {
      const callSid = p.CallSid;
      const appel = (await lireAppel(callSid)) || { call_sid: callSid, appelant: p.From || null, historique: [], fiche: { perso: true } };
      const message = String(p.SpeechResult || "").trim();
      appel.fiche = { ...(appel.fiche || {}), perso: true, ...(message ? { message } : {}) };
      await cloturer(appel);
      return res.status(200).send(twimlMerciPerso(VOIX));
    }

    // ================= Côté Cyrille (appel de brief) =================
    if (etape === "brief") {
      const appelCallSid = req.query.appel;
      const appel = await lireAppel(appelCallSid);
      const texte = briefingTexte((appel && appel.fiche) || {});
      const action = `${baseUrl(req)}/api/voix-rms?etape=brief_reponse&appel=${encodeURIComponent(appelCallSid)}`;
      return res.status(200).send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="dtmf" numDigits="1" timeout="9" language="fr-FR" action="${xml(action)}" method="POST">
    <Say voice="${VOIX}" language="fr-FR">Bonjour Cyrille, c'est votre secrétaire. ${xml(texte)} Tapez 1 pour prendre l'appel. Tapez 2 pour laisser un message.</Say>
  </Gather>
  <Say voice="${VOIX}" language="fr-FR">Pas de réponse, je laisse prendre un message.</Say>
  <Hangup/>
</Response>`);
    }

    if (etape === "brief_reponse") {
      const appelCallSid = req.query.appel;
      const digits = String(p.Digits || "").trim();
      const parole = String(p.SpeechResult || "").toLowerCase();
      // 10/12/2026 : uniquement les touches. Le filtrage d'appels de l'iPhone (voix anglaise)
      // décrochait et sa voix était prise pour un "oui" : l'appelant était mis en relation avec le robot.
      const accepte = digits === "1";
      const refuse = digits === "2";
      // 10/12/2026 : une autre voix (filtrage d'appels de l'iPhone, messagerie) ne doit pas
      // compter comme un refus : on repose la question une fois, sinon "injoignable".
      if (!accepte && !refuse) {
        const essai = Number(req.query.essai || 1);
        if (essai < 2) {
          const action2 = `${baseUrl(req)}/api/voix-rms?etape=brief_reponse&appel=${encodeURIComponent(appelCallSid)}&essai=2`;
          return res.status(200).send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="dtmf" numDigits="1" timeout="8" language="fr-FR" action="${xml(action2)}" method="POST">
    <Say voice="${VOIX}" language="fr-FR">Cyrille, un appel vous attend. Tapez 1 pour le prendre, ou 2 pour laisser un message.</Say>
  </Gather>
  <Hangup/>
</Response>`);
        }
        return res.status(200).send("<Response><Hangup/></Response>"); // le callback de statut reprend l'appelant
      }
      if (accepte) {
        await sb(`appels_rms?call_sid=eq.${encodeURIComponent(appelCallSid)}`, {
          method: "PATCH", prefer: "return=minimal",
          body: JSON.stringify({ transfert_resultat: "accepte", updated_at: new Date().toISOString() }),
        });
        await twilioApi(`/Calls/${appelCallSid}.json`, { Twiml: twimlConference(appelCallSid) }, "POST");
        return res.status(200).send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${VOIX}" language="fr-FR">Je vous passe l'appel.</Say>
  <Dial><Conference beep="false" startConferenceOnEnter="true" endConferenceOnExit="true" waitUrl="">attente-${xml(appelCallSid)}</Conference></Dial>
</Response>`);
      }
      await sb(`appels_rms?call_sid=eq.${encodeURIComponent(appelCallSid)}`, {
        method: "PATCH", prefer: "return=minimal",
        body: JSON.stringify({ transfert_resultat: "refuse", updated_at: new Date().toISOString() }),
      });
      // Fait ressortir l'appelant de la file d'attente vers la suite de la conversation
      await twilioApi(`/Calls/${appelCallSid}.json`, {
        Url: `${baseUrl(req)}/api/voix-rms?etape=apres_refus&appel=${encodeURIComponent(appelCallSid)}`,
        Method: "POST",
      }, "POST");
      return res.status(200).send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${VOIX}" language="fr-FR">Très bien, je lui transmets le message.</Say>
  <Hangup/>
</Response>`);
    }

    // Callback de statut de l'appel de brief : couvre le cas où Cyrille ne décroche pas du tout
    if (etape === "brief_statut") {
      const appelCallSid = req.query.appel;
      const appel = await lireAppel(appelCallSid);
      if (appel && !appel.transfert_resultat) {
        await sb(`appels_rms?call_sid=eq.${encodeURIComponent(appelCallSid)}`, {
          method: "PATCH", prefer: "return=minimal",
          body: JSON.stringify({ transfert_resultat: "injoignable", updated_at: new Date().toISOString() }),
        });
        await twilioApi(`/Calls/${appelCallSid}.json`, {
          Url: `${baseUrl(req)}/api/voix-rms?etape=apres_refus&appel=${encodeURIComponent(appelCallSid)}`,
          Method: "POST",
        }, "POST");
      }
      return res.status(200).send("<Response/>");
    }

    // L'appelant revient après un refus / injoignable : on reprend la conversation
    if (etape === "apres_refus") {
      const callSid = req.query.appel || p.CallSid;
      const appel = (await lireAppel(callSid)) || { call_sid: callSid, historique: [], fiche: {} };
      const demarcheur = (appel.fiche || {}).motif === "demarcheur";
      const texte = demarcheur
        ? "Il n'est pas disponible pour l'instant, je lui transmets. Merci et bonne journée."
        : "Il n'est pas disponible pour l'instant. Soit il vous rappelle, et vous me dites quand ça vous arrange. Soit je peux peut-être vous aider, j'ai quelques informations. Qu'est-ce que vous préférez ?";
      appel.historique = [...(appel.historique || []), { role: "assistant", content: JSON.stringify({ reponse: texte, termine: demarcheur, transfert: false, fiche: appel.fiche || {} }) }];
      await enregistrerAppel(appel);
      if (demarcheur) { await cloturer(appel); return res.status(200).send(twimlFin(texte)); }
      return res.status(200).send(twimlEcoute(req, texte));
    }

    return res.status(200).send(twimlFin("Désolé, un petit souci technique. Rappelez-nous un peu plus tard."));
  } catch (e) {
    console.error("voix-rms:", e.message);
    return res.status(200).send(twimlFin("Désolé, un petit souci technique. Rappelez-nous un peu plus tard."));
  }
}
