// api/_laposte.js — connexion aux API La Poste (16/12/2026)
// Lettre suivie (API Affranchissement courrier suivi) et Lettre Recommandée en Ligne.
// Compte applicatif : A26230.HSO.HSO.RESINE_MARBRE_SOL
//
// Variables d'environnement Vercel (à renseigner à la main, jamais dans le code) :
//   LAPOSTE_CONSUMER_KEY     « Clé du consommateur »
//   LAPOSTE_CONSUMER_SECRET  « Secret du consommateur »
//   LAPOSTE_ENV              « recette » (tests) ou « production »
//
// Règle La Poste : le jeton (token) ne doit être redemandé QU'À son expiration
// ou en cas d'erreur, jamais à chaque requête. D'où le cache ci-dessous.

const ENV = (process.env.LAPOSTE_ENV || "recette").toLowerCase();

// Recette : adresses communiquées par le support API le 16/12/2026.
// Production : à compléter quand La Poste les donnera (après validation).
const BASES = {
  recette: "https://apim-gw-vente-acc.net.extra.laposte.fr",
  production: process.env.LAPOSTE_BASE_URL_PROD || "",
};

export const LAPOSTE_URLS = (() => {
  const b = BASES[ENV] || BASES.recette;
  return {
    token: `${b}/token`,
    // Lettre suivie
    affranchissementSuivi: `${b}/postageExternal/v1`,
    // Lettre Recommandée en Ligne
    lrelCommande: `${b}/LHPRODiscovery/v1`,
    lrelCommandes: `${b}/partnerOrdersInformationLH/v2`,
    // Suivi des plis (commun)
    suivi: `${b}/trackedItemStatus/v2`,
  };
})();

// Valeurs de test imposées par La Poste pour la LReL en recette.
export const LREL_TEST = {
  customer_coclico: "1234",
  partner_coclico: "5678",
  contract_number: "D-611226-1", // donné par le support (la doc v1.3 cite D-123456-1)
};

// Cache du jeton : partagé entre les requêtes d'une même instance Vercel.
let jeton = null; // { valeur, expireA (ms) }
let demandeEnCours = null; // évite deux demandes simultanées

const MARGE_MS = 60 * 1000; // on renouvelle 1 min avant l'expiration

async function demanderJeton() {
  const key = process.env.LAPOSTE_CONSUMER_KEY;
  const secret = process.env.LAPOSTE_CONSUMER_SECRET;
  if (!key || !secret) throw new Error("LAPOSTE_CONSUMER_KEY / LAPOSTE_CONSUMER_SECRET manquants dans Vercel");

  const basic = Buffer.from(`${key}:${secret}`).toString("base64");
  const r = await fetch(LAPOSTE_URLS.token, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams({ grant_type: "client_credentials" }).toString(),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) {
    throw new Error(`La Poste token ${r.status}: ${JSON.stringify(d).slice(0, 300)}`);
  }
  const dureeS = Number(d.expires_in) || 3600;
  jeton = { valeur: d.access_token, expireA: Date.now() + dureeS * 1000 };
  return jeton.valeur;
}

// Renvoie un jeton valide (depuis le cache si possible).
export async function jetonLaPoste({ forcer = false } = {}) {
  if (!forcer && jeton && Date.now() < jeton.expireA - MARGE_MS) return jeton.valeur;
  if (!demandeEnCours) {
    demandeEnCours = demanderJeton().finally(() => { demandeEnCours = null; });
  }
  return demandeEnCours;
}

// Infos sur le jeton en cache (pour le diagnostic, sans exposer le jeton).
export function etatJeton() {
  return jeton
    ? { enCache: true, expireDansS: Math.round((jeton.expireA - Date.now()) / 1000) }
    : { enCache: false };
}

// Appel générique d'une API La Poste avec le jeton.
// En cas de 401 (jeton expiré/révoqué) : on renouvelle UNE fois et on réessaie.
// Journal des échanges (exigé par La Poste pour valider le passage en production :
// exemples de requêtes/réponses JSON, 75 requêtes de test minimum). Le PDF n'est pas stocké.
async function journaliser(ligne) {
  const U = process.env.SUPABASE_URL, K = process.env.SUPABASE_SERVICE_KEY;
  if (!U || !K) return;
  try {
    await fetch(`${U}/rest/v1/laposte_journal`, {
      method: "POST",
      headers: { apikey: K, Authorization: `Bearer ${K}`, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ environnement: ENV, ...ligne }),
    });
  } catch (_) { /* le journal ne doit jamais bloquer un envoi */ }
}

function sansPdf(body) {
  if (!body || typeof body !== "object") return body ?? null;
  const c = JSON.parse(JSON.stringify(body));
  for (const a of c.attachments || []) if (a.attachment) a.attachment = `<PDF base64 ${a.attachment.length} car.>`;
  return c;
}

export async function laposte(url, { method = "GET", body, headers = {}, api = "", commandeId = null } = {}) {
  const appel = async (tok) =>
    fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${tok}`,
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

  let r = await appel(await jetonLaPoste());
  if (r.status === 401) {
    jeton = null;
    r = await appel(await jetonLaPoste({ forcer: true }));
  }

  const type = r.headers.get("content-type") || "";
  const data = /json/i.test(type) ? await r.json().catch(() => null) : await r.arrayBuffer();
  await journaliser({
    api, methode: method, url, requete: sansPdf(body), statut_http: r.status,
    reponse: data instanceof ArrayBuffer ? { fichier: type, octets: data.byteLength } : data,
    commande_id: commandeId,
  });
  return { ok: r.ok, status: r.status, contentType: type, data };
}

// ---------------------------------------------------------------------------
// Lettre Recommandée en Ligne (doc « CI - API partnerOrderLHPro & partnerOrdersInformationLH v1.3 »)
// Recette : API « découverte » LHPRODiscovery (données bouchonnées, mono-destinataire),
// coclicos/contrat de test imposés + en-tête x-ct-requester vide.
// Production : partnerOrderLHPRO avec le vrai coclico et le vrai n° de contrat.

const coupe = (t, n) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, n);
// Caractères autorisés par La Poste : lettres (accents ok), chiffres, espace, - . _ '
const net = (t, n) => coupe(String(t ?? "").replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N} \-._']/gu, " "), n);

// « 12 rue des Lilas\n56400 Auray » -> blocs add4 / zip_code / town (+ add2/add3/add5 si plus de lignes)
export function adressePostale(nom, texte, extra = {}) {
  const lignes = String(texte || "").split(/\n|,/).map((l) => l.trim()).filter(Boolean);
  let zip = "", town = "", iCp = -1;
  for (let i = lignes.length - 1; i >= 0; i--) {
    const m = lignes[i].match(/\b(\d{5})\b\s*(.*)$/);
    if (m) { zip = m[1]; town = m[2] || ""; iCp = i; break; }
  }
  const avant = iCp >= 0 ? lignes.slice(0, iCp) : lignes;
  if (!town && iCp >= 0 && lignes[iCp + 1]) town = lignes[iCp + 1];
  const add4 = avant.length ? avant[avant.length - 1] : "";
  const complements = avant.slice(0, -1);
  const a = {
    name1: net(nom, 38),
    add2: net(complements[0], 38),
    add3: net(complements[1], 38),
    add4: net(add4, 38),
    add5: "",
    zip_code: zip,
    town: net(town, 32).toUpperCase(),
    country_code: "FR",
    ...extra,
  };
  const manque = [];
  if (!a.name1) manque.push("nom");
  if (!a.add4) manque.push("rue");
  if (!/^\d{5}$/.test(a.zip_code)) manque.push("code postal");
  if (!a.town) manque.push("ville");
  return { adresse: a, manque };
}

// Commande d'une LReL pour UN destinataire.
// pdfBase64 : le courrier (PDF >= 1.4, 20 Mo max). avecAR : avis de réception numérique.
export async function commanderRecommande({
  pdfBase64, nomDocument, expediteur, destinataire, emailExpediteur,
  avecAR = true, reference = "", nomCommande = "", adresseSurFeuilleSeparee = true, commandeId = null,
}) {
  const recette = ENV !== "production";
  const ids = recette
    ? LREL_TEST
    : {
        customer_coclico: process.env.LAPOSTE_COCLICO || "6311320",
        partner_coclico: process.env.LAPOSTE_COCLICO || "6311320",
        contract_number: process.env.LAPOSTE_LREL_CONTRAT || "",
      };
  if (!ids.contract_number) throw new Error("LAPOSTE_LREL_CONTRAT manquant (n° de contrat LReL de production)");

  const body = {
    order_name: coupe(nomCommande || `Skyeco IA ${reference}`, 36),
    customer_coclico: ids.customer_coclico,
    partner_coclico: ids.partner_coclico,
    contract_number: ids.contract_number,
    address_control_flag: false,
    enveloppe_t_flag: false,
    service_code: avecAR ? "numericAckReceiptFlag" : null,
    product_id: "J7", // J+3 (I3 = J+2)
    reference_client: coupe(reference, 40),
    sous_compte: "SKYECO-IA",
    attachments: [{
      attachment: pdfBase64,
      attachment_name: coupe(nomDocument || "Courrier", 40),
      color_printing_flag: false,
      duplex_printing_flag: false,
      address_sheet_flag: adresseSurFeuilleSeparee,
      sender: { ...expediteur, email: coupe(emailExpediteur, 50) },
      receivers: [{ ...destinataire, receiver_reference: coupe(reference, 26) }],
    }],
  };
  const url = recette ? `${LAPOSTE_URLS.lrelCommande}/lh/pro/orders`
                      : `${LAPOSTE_URLS.lrelCommande.replace("LHPRODiscovery", "partnerOrderLHPRO")}/lh/pro/orders`;
  const r = await laposte(url, {
    method: "POST", body, headers: recette ? { "x-ct-requester": "" } : {}, api: "lrel_commande", commandeId,
  });
  const d = r.data && !(r.data instanceof ArrayBuffer) ? r.data : null;
  if (!r.ok || !d?.order_id) {
    const errs = (d?.errors || []).map((e) => `${e.code}: ${e.message}`).join(" | ");
    throw new Error(`LReL ${r.status} ${errs || JSON.stringify(d).slice(0, 300)}`);
  }
  const pli = d.letters?.[0]?.smartdata || {};
  return {
    environnement: recette ? "recette" : "production",
    order_id: d.order_id,
    statut: d.order_status?.status || d.order_status?.status_code || null,
    numero_suivi: pli.item_id || null,
    cle: pli.item_id_cckey || null,
  };
}

// Statut d'une commande LReL (CREATED, CHECK_OK, PROCESSED, ACK_RECEIPT_GENERATED, FAILED…)
export async function etatRecommande(orderId, commandeId = null) {
  const r = await laposte(`${LAPOSTE_URLS.lrelCommandes}/orders/${encodeURIComponent(orderId)}`, {
    api: "lrel_consultation", commandeId, headers: ENV !== "production" ? { "x-ct-requester": "" } : {},
  });
  if (!r.ok) throw new Error(`Suivi LReL ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`);
  const d = r.data || {};
  return {
    statut: d.order_status?.status || d.order_status?.status_code || null,
    libelle: d.order_status?.status_label || null,
    plis: (d.letters || []).map((l) => ({ statut: l.status_code, numero_suivi: l.smartdata?.item_id })),
  };
}

// Fichiers : PDDN (preuve de dépôt, par commande) ; PDC / ARN (preuve de contenu / AR, par pli)
export async function fichierRecommande({ orderId, numeroSuivi, type }) {
  const url = type === "PDDN" || type === "DOC"
    ? `${LAPOSTE_URLS.lrelCommandes}/orders/${encodeURIComponent(orderId)}/files/${type}/file`
    : `${LAPOSTE_URLS.lrelCommandes}/letters/${encodeURIComponent(numeroSuivi)}/files/${type}/file`;
  return laposte(url, { headers: { Accept: "*/*" }, api: `lrel_fichier_${type}` });
}
