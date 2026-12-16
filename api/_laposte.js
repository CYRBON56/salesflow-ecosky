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
  contract_number: "D-611226-1",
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
export async function laposte(url, { method = "GET", body, headers = {} } = {}) {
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
  const data = type.includes("application/json") ? await r.json().catch(() => null) : await r.arrayBuffer();
  return { ok: r.ok, status: r.status, contentType: type, data };
}

// À COMPLÉTER dès réception de la documentation (format exact des requêtes) :
//  - creerLettreSuivie(destinataire, expediteur, pdf)  -> POST LAPOSTE_URLS.affranchissementSuivi/...
//  - commanderRecommande(destinataire, expediteur, pdf) -> POST LAPOSTE_URLS.lrelCommande/...
//  - suivrePli(numero)                                  -> GET  LAPOSTE_URLS.suivi/...
