// api/_perso.js (09/12/2026)
// Famille / amis de Cyrille (table Supabase contacts_perso) : la secrétaire IA ne leur
// fait PAS la conversation. Simple messagerie : une phrase d'accueil, la personne dit son
// message (reconnaissance vocale Twilio, pas d'IA), et Cyrille reçoit le message par SMS.

function xml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function toE164Perso(phone) {
  const d = String(phone || "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("33") && d.length === 11) return "+" + d;
  if (d.startsWith("0") && d.length === 10) return "+33" + d.slice(1);
  return String(phone || "").startsWith("+") ? String(phone) : null;
}

// Renvoie { nom, prenomAccueil } si le numéro est dans contacts_perso, sinon null.
export async function chercherPerso(from) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  const tel = toE164Perso(from);
  if (!url || !key || !tel) return null;
  try {
    const res = await fetch(`${url}/rest/v1/contacts_perso?telephone=eq.${encodeURIComponent(tel)}&select=prenom`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
    if (!res.ok) return null;
    const rows = await res.json();
    if (!rows || !rows[0]) return null;
    const nom = String(rows[0].prenom || "").trim();
    // On ne dit le prénom que si c'est un vrai prénom (un seul mot, sans chiffre),
    // pas une étiquette du répertoire comme "Maman Lucas" ou "U14 Moreac".
    const prenomAccueil = /^[A-Za-zÀ-ÿ'-]+$/.test(nom) ? nom : "";
    return { nom: nom || "Proche", prenomAccueil };
  } catch (e) {
    console.error("contacts_perso:", e.message);
    return null;
  }
}

// TwiML messagerie : accueil + écoute du message, puis POST vers actionUrl (SpeechResult).
export function twimlMessageriePerso(actionUrl, prenomAccueil, voix) {
  const bonjour = prenomAccueil ? `Bonjour ${prenomAccueil} !` : "Bonjour !";
  const texte = `${bonjour} Cyrille ne peut pas répondre pour le moment. Laissez-lui votre message, il vous rappelle.`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" language="fr-FR" profanityFilter="false" speechTimeout="3" timeout="10" action="${xml(actionUrl)}" method="POST">
    <Say voice="${xml(voix)}" language="fr-FR">${xml(texte)}</Say>
  </Gather>
  <Hangup/>
</Response>`;
}

export function twimlMerciPerso(voix) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${xml(voix)}" language="fr-FR">C'est noté, je lui transmets. À bientôt !</Say>
  <Hangup/>
</Response>`;
}
