// api/balise-google-label.js — 26/12/2026 : lit l'étiquette publique de la conversion « Demande de devis artisan » (celle qui figure dans la balise des pages).
import { gaql } from "./_google-ads.js";
export default async function handler(req, res) {
  try {
    const l = await gaql({ id: "7849903984", login: "7849903984" },
      "SELECT conversion_action.name, conversion_action.tag_snippets, conversion_action.attribution_model_settings.attribution_model, conversion_action.value_settings.default_value, conversion_action.value_settings.always_use_default_value FROM conversion_action WHERE conversion_action.status = 'ENABLED'");
    return res.json({ ok: true, conversions: l.map(({ conversionAction: c }) => ({ nom: c.name, attribution: c.attributionModelSettings?.attributionModel, valeur: c.valueSettings,
      envoi: (JSON.stringify(c.tagSnippets || []).match(/AW-\d+\/[\w-]+/) || [null])[0] })) });
  } catch (e) { console.error("balise-google-label:", e.message); return res.status(500).json({ ok: false }); }
}
