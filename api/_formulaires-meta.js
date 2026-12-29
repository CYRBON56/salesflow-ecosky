// api/_formulaires-meta.js (29/12/2026)
// Chaque formulaire Facebook d'un artisan doit demander l'e-mail (il sert à envoyer les devis).
// Meta ne permet pas de modifier un formulaire publié : on le lit une seule fois, on garde sa définition
// (table meta_formulaires) et on prévient Skyeco si l'e-mail manque, pour en refaire un avant la campagne.
import { sb, envoyerMail, esc, EMAIL_RMS } from "./_artisan-lib.js";

export const demandeEmail = (questions) => (questions || []).some((q) => ["EMAIL", "WORK_EMAIL"].includes(String(q.type || "").toUpperCase()));

export async function controlerFormulaire(graph, page, form, artisan) {
  const deja = await sb(`meta_formulaires?id=eq.${encodeURIComponent(form.id)}&select=id`);
  if (deja?.length) return null;
  const def = await graph(`${form.id}?fields=id,name,status,locale,questions`);
  if (!Array.isArray(def.questions)) return null; // lecture incomplète : on réessaiera
  for (const champs of ["context_card,thank_you_page", "legal_content,privacy_policy_url", "follow_up_action_url,is_optimized_for_quality"]) {
    try { Object.assign(def, await graph(`${form.id}?fields=${champs}`)); } catch (e) { console.error("formulaire Meta", champs, e.message); }
  }
  const ok = demandeEmail(def.questions);
  await sb("meta_formulaires", { method: "POST", prefer: "return=minimal", body: JSON.stringify({ id: form.id, page_id: page, artisan_id: artisan.id, nom: form.name, email_demande: ok, definition: def }) });
  if (!ok) await envoyerMail({ to: EMAIL_RMS, subject: `[${artisan.entreprise}] Formulaire Facebook sans e-mail`,
    html: `<p>Le formulaire <b>${esc(form.name)}</b> ne demande pas l'e-mail du client.</p><p>Il ne peut plus être modifié : refaites-le avec la question E-mail avant de lancer la campagne.</p>` }).catch(() => null);
  return ok;
}
