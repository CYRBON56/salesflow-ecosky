// api/admin-provision-ligne-rms.js (09/12/2026)
// Achète UNE FOIS un numéro Twilio français et le branche sur api/voix-rms.js
// (secrétaire RMS EcoSky, 100% Twilio). Protégé par CRON_SECRET (Bearer), comme les crons.
// GET /api/admin-provision-ligne-rms  avec  Authorization: Bearer <CRON_SECRET>

const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;

async function twilio(path, params, method = "POST") {
  const auth = Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString("base64");
  const url = `https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}${path}`;
  const res = await fetch(method === "GET" ? `${url}?${new URLSearchParams(params || {}).toString()}` : url, {
    method,
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: method === "GET" ? undefined : (params ? new URLSearchParams(params).toString() : undefined),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

// Conformité réglementaire (Bundles) : API séparée (numbers.twilio.com), pas sous /Accounts/{Sid}
async function twilioNumbers(path, params, method = "GET") {
  const auth = Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString("base64");
  const url = `https://numbers.twilio.com${path}`;
  const res = await fetch(method === "GET" ? `${url}?${new URLSearchParams(params || {}).toString()}` : url, {
    method,
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: method === "GET" ? undefined : (params ? new URLSearchParams(params).toString() : undefined),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

function baseUrl(req) {
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  return `https://${host}`;
}

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ erreur: "non autorisé" });

  try {
    const base = baseUrl(req);
    const voiceUrl = `${base}/api/voix-rms?etape=debut`;
    const statusUrl = `${base}/api/voix-rms?etape=fin`;

    // Diagnostic (ne rachète rien) : ?diag=1&numero=+33...
    if (req.query && req.query.diag) {
      const numero = req.query.numero;
      const liste = await twilio("/IncomingPhoneNumbers.json", { PhoneNumber: numero, PageSize: "5" }, "GET");
      const num = (liste.data.incoming_phone_numbers || [])[0];
      const appelsEntrants = await twilio("/Calls.json", { To: numero, PageSize: "10" }, "GET");
      const appelsBrief = process.env.TWILIO_TO_NUMBER ? await twilio("/Calls.json", { To: process.env.TWILIO_TO_NUMBER, PageSize: "10" }, "GET") : { data: {} };
      const dernier = (appelsEntrants.data.calls || [])[0];
      let fiche = null;
      let notifsBrief = null;
      if (dernier) {
        const n = await twilio(`/Calls/${dernier.sid}/Notifications.json`, null, "GET");
        fiche = { notifications: n.data.notifications || [] };
      }
      const dernierBrief = (appelsBrief.data.calls || [])[0];
      if (dernierBrief) {
        const n2 = await twilio(`/Calls/${dernierBrief.sid}/Notifications.json`, null, "GET");
        notifsBrief = { notifications: n2.data.notifications || [] };
      }
      const compte = await twilio(".json", null, "GET");
      return res.status(200).json({
        compte_twilio: { type: compte.data.type, status: compte.data.status, friendly_name: compte.data.friendly_name },
        numero_config: num ? { sid: num.sid, voice_url: num.voice_url, voice_method: num.voice_method, status_callback: num.status_callback, sms_url: num.sms_url } : null,
        derniers_appels_entrants: (appelsEntrants.data.calls || []).map((c) => ({ sid: c.sid, from: c.from, to: c.to, status: c.status, duration: c.duration, start_time: c.start_time, direction: c.direction, price: c.price })),
        derniers_appels_vers_cyrille: (appelsBrief.data.calls || []).map((c) => ({ sid: c.sid, from: c.from, to: c.to, status: c.status, duration: c.duration, start_time: c.start_time, direction: c.direction })),
        notifications_dernier_appel: fiche,
        notifications_dernier_appel_brief: notifsBrief,
      });
    }

    // 1) Cherche un numéro français disponible
    const recherche = await twilio("/AvailablePhoneNumbers/FR/Local.json", { PageSize: "5" }, "GET");
    if (!recherche.ok) return res.status(502).json({ etape: "recherche", erreur: recherche.data });
    const dispo = (recherche.data.available_phone_numbers || [])[0];
    if (!dispo) return res.status(404).json({ erreur: "aucun numéro français disponible chez Twilio en ce moment" });

    // 1bis) Un numéro français exige une adresse enregistrée (AddressSid) : on réutilise
    // celle déjà présente sur le compte (utilisée pour les 10 numéros Léa/Camille).
    const adresses = await twilio("/Addresses.json", { PageSize: "5" }, "GET");
    const adresse = adresses.ok ? (adresses.data.addresses || [])[0] : null;
    if (!adresse) return res.status(422).json({ etape: "adresse", erreur: "Aucune adresse enregistrée trouvée sur le compte Twilio (nécessaire pour un numéro français).", detail: adresses.data });

    // 1ter) Un numéro local français exige aussi un "Bundle" réglementaire approuvé
    // (dossier KYC déjà déposé pour les 10 numéros Léa/Camille) : on le réutilise.
    const bundles = await twilioNumbers("/v2/RegulatoryCompliance/Bundles", { Status: "twilio-approved", PageSize: "10" });
    const bundlesFr = bundles.ok ? (bundles.data.results || []).filter((b) => (b.iso_country || "").toUpperCase() === "FR") : [];
    const bundle = bundlesFr[0] || (bundles.ok ? (bundles.data.results || [])[0] : null);
    if (!bundle) return res.status(422).json({ etape: "bundle", erreur: "Aucun dossier réglementaire (Bundle) approuvé trouvé sur le compte Twilio pour la France.", detail: bundles.data });

    // 2) Achète le numéro et le branche directement sur voix-rms
    const achat = await twilio("/IncomingPhoneNumbers.json", {
      PhoneNumber: dispo.phone_number,
      VoiceUrl: voiceUrl,
      VoiceMethod: "POST",
      StatusCallback: statusUrl,
      StatusCallbackMethod: "POST",
      FriendlyName: "RMS EcoSky — Secrétaire (Twilio direct)",
      AddressSid: adresse.sid,
      BundleSid: bundle.sid,
    });
    if (!achat.ok) return res.status(502).json({ etape: "achat", erreur: achat.data, bundle_utilise: bundle.sid, adresse_utilisee: adresse.sid });

    return res.status(200).json({
      ok: true,
      numero: achat.data.phone_number,
      sid: achat.data.sid,
      voiceUrl,
      message: `Numéro ${achat.data.phone_number} acheté et branché sur ${voiceUrl}`,
    });
  } catch (e) {
    console.error("admin-provision-ligne-rms:", e.message);
    return res.status(500).json({ erreur: e.message });
  }
}
