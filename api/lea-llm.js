// api/lea-llm.js (03/12/2026)
// « Cerveau » de la conversation en direct des appels sortants (Léa / Camille).
// Appelé par la fonction Supabase lea-relay à chaque réplique de l'artisan : renvoie la
// réponse de l'agent EN FLUX (texte brut), pour que la voix commence à parler tout de suite.
// Sécurité : le jeton unique de l'appel (appels_sortants.relay_jeton) doit correspondre.
import { sb } from "./_appels-lib.js";
import { consignesParlees, contexteAppel } from "./voix-campagne.js";

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const MODELE = "claude-haiku-5-5";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).send("POST");
  const { appel, jeton, messages } = req.body || {};
  if (!appel || !jeton || !Array.isArray(messages)) return res.status(400).send("paramètres manquants");
  let a;
  try {
    const rows = await sb(`appels_sortants?id=eq.${encodeURIComponent(appel)}&select=id,relay_jeton,telephone,entreprise,metier,commune,fiche,campagne:campagnes_appels(agent)`);
    a = rows && rows[0];
  } catch (e) {
    return res.status(500).send("lecture");
  }
  if (!a || a.relay_jeton !== jeton) return res.status(403).send("refusé");

  // 04/12/2026 : répondeur non détecté par Twilio (Léa restait jusqu'à 4 min à parler à une
  // messagerie « tapez 1, tapez 2… »). Si la dernière phrase entendue est une phrase de
  // messagerie, on dit une phrase courte et on raccroche ; l'appel est classé « messagerie ».
  const dernier = [...messages].reverse().find((m) => m && m.role === "user");
  const REPONDEUR = /(tapez|faites le|faites-le)\s*(le\s*)?(un|1|deux|2|trois|3|di[eè]se|étoile)\b|apr[eè]s le bip|laissez[- ](votre|un|moi un) message|enregistrer votre message|dur[ée]e maximale|bo[iî]te vocale|n'est pas disponible pour le moment|n'est pas joignable|je n'ai pas compris votre commande/i;
  if (dernier && !(a.fiche && a.fiche._entrant) && REPONDEUR.test(String(dernier.content || ""))) {
    try {
      await sb(`appels_sortants?id=eq.${encodeURIComponent(appel)}`, {
        method: "PATCH", prefer: "return=minimal",
        body: JSON.stringify({ statut: "messagerie", fiche: { ...(a.fiche || {}), repondeur: true }, resume: "Répondeur (détecté pendant l'appel)", updated_at: new Date().toISOString() }),
      });
    } catch (e) { console.error("lea-llm répondeur:", e.message); }
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("Je vous rappellerai un peu plus tard. Bonne journée ! [FIN]");
  }

  const histo = messages
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && String(m.content || "").trim())
    .slice(-40)
    .map((m) => ({ role: m.role, content: String(m.content) }));
  const msgs = [{ role: "user", content: contexteAppel(a) }, ...histo];
  // Claude exige une alternance user/assistant : on fusionne les messages consécutifs du même rôle
  const propres = [];
  for (const m of msgs) {
    const d = propres[propres.length - 1];
    if (d && d.role === m.role) d.content += "\n" + m.content;
    else propres.push({ ...m });
  }

  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODELE, max_tokens: 300, stream: true, system: consignesParlees(a.campagne?.agent || "lea"), messages: propres }),
  });
  if (!r.ok || !r.body) {
    console.error("lea-llm Claude:", r.status, await r.text().catch(() => ""));
    return res.status(502).send("");
  }
  res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache", "X-Accel-Buffering": "no" });
  const lecteur = r.body.getReader();
  const dec = new TextDecoder();
  let tampon = "";
  while (true) {
    const { value, done } = await lecteur.read();
    if (done) break;
    tampon += dec.decode(value, { stream: true });
    let i;
    while ((i = tampon.indexOf("\n")) >= 0) {
      const ligne = tampon.slice(0, i).trim();
      tampon = tampon.slice(i + 1);
      if (!ligne.startsWith("data:")) continue;
      try {
        const ev = JSON.parse(ligne.slice(5).trim());
        if (ev.type === "content_block_delta" && ev.delta?.text) res.write(ev.delta.text);
      } catch (_) { /* ligne incomplète */ }
    }
  }
  res.end();
}
