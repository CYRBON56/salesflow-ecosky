// api/pilote.js — 22/12/2026 : tout Skyeco au même endroit (page skyeco.fr/suivi).
// Code maître obligatoire. Actions : resume, mails, sms, audits, textes, pause, stop.
import { sb, ipDe, nbEssais, noterEssai, estCodeMaitre, soldeDepuis } from "./_artisan-lib.js";
import { texteInvitation } from "./campagne-sms.js";
import { construireEmail } from "./cron/envoyer-skyeco-artisans.js";

const PAUSES = { mail: "campagne_mail_pause", sms: "campagne_auto_pause" };
const PAR_PAGE = 50;
const nettoyer = (s) => String(s || "").replace(/[^\p{L}\p{N}@. _-]/gu, "").trim().slice(0, 60);

async function clients() {
  const l = await sb("artisans_clients?actif=eq.true&archive_le=is.null&select=id,slug,entreprise,zone,telephone,derniere_connexion_le,invitation_activee_le,pause_budget,pause_budget_meta,arret_auto_suspendu,arret_demande_le&order=created_at.asc") || [];
  if (!l.length) return [];
  const ids = l.map((a) => a.id).join(",");
  const [mv, ct] = await Promise.all([
    sb(`artisan_mouvements?artisan_id=in.(${ids})&select=artisan_id,type,montant,part_pub,part_rms`),
    sb(`artisan_contacts?artisan_id=in.(${ids})&select=artisan_id,nom,telephone,commune,travaux,statut,created_at&order=created_at.desc&limit=500`),
  ]);
  return l.map(({ id, ...a }) => {
    const c = (ct || []).filter((x) => x.artisan_id === id), s = soldeDepuis((mv || []).filter((x) => x.artisan_id === id));
    return { ...a, verse: s.verse, budget_pub: s.budget_pub, depense: s.depense, solde: s.solde, contacts: c.length, a_rappeler: c.filter((x) => x.statut === "nouveau").length,
      derniers: c.slice(0, 5).map(({ artisan_id, ...x }) => x) };
  });
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store"); res.setHeader("X-Robots-Tag", "noindex");
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  const b = typeof req.body === "object" && req.body ? req.body : {};
  try {
    const ip = ipDe(req), code = String(b.code || "");
    if ((await nbEssais("admin_ip", ip, 15)) >= 5) return res.status(429).json({ ok: false, erreur: "Trop d'essais. Réessayez dans 15 minutes." });
    if (code.trim().length < 12 || !(await estCodeMaitre(code))) { await noterEssai("admin_ip", ip); return res.status(401).json({ ok: false, erreur: "Code maître incorrect." }); }

    if (b.action === "resume") {
      const [r, c, p, ab] = await Promise.all([
        sb("rpc/pilote_resume", { method: "POST", body: "{}" }), clients(),
        sb(`app_secrets?cle=in.(${Object.values(PAUSES).join(",")})&select=cle,valeur`),
        sb("rpc/campagne_ab_bilan", { method: "POST", body: "{}" }).catch(() => []),
      ]);
      const enPause = (k) => (p || []).some((x) => x.cle === PAUSES[k] && x.valeur === "1");
      return res.json({ ok: true, ...r, test_ab: ab || [], clients: c, pause: { mail: enPause("mail"), sms: enPause("sms") } });
    }
    const page = Math.max(0, parseInt(b.page, 10) || 0), q = nettoyer(b.q), suite = `&limit=${PAR_PAGE + 1}&offset=${page * PAR_PAGE}`;
    const rendre = (l) => res.json({ ok: true, lignes: (l || []).slice(0, PAR_PAGE), suite: (l || []).length > PAR_PAGE });
    if (b.action === "marketing") { // mails et SMS réunis, un artisan = une ligne, du plus chaud au plus froid
      const filtre = ["rappeler", "chaud", "tiede", "froid", "faits", "archives", "tous"].includes(b.filtre) ? b.filtre : "rappeler";
      const r = await sb("rpc/marketing_contacts", { method: "POST", body: JSON.stringify({ p_filtre: filtre, p_q: q.replace(/[%_]/g, ""), p_limite: PAR_PAGE + 1, p_decalage: page * PAR_PAGE }) });
      return res.json({ ok: true, compte: r.compte, lignes: r.lignes.slice(0, PAR_PAGE), suite: r.lignes.length > PAR_PAGE });
    }
    if (b.action === "marketing_etat") { // ce que Cyrille note après l'appel ; vide = remis dans la liste
      const cle = String(b.cle || "").trim().slice(0, 120);
      if (!cle || !["rappele", "interesse", "pas_interesse", "archive", ""].includes(b.etat)) return res.status(400).json({ ok: false });
      if (!b.etat) await sb(`marketing_suivi?cle=eq.${encodeURIComponent(cle)}`, { method: "DELETE", prefer: "return=minimal" });
      else await sb("marketing_suivi?on_conflict=cle", { method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: JSON.stringify({ cle, etat: b.etat, note: String(b.note || "").trim().slice(0, 500) || null, maj: new Date().toISOString() }) });
      return res.json({ ok: true });
    }
    if (b.action === "mails") {
      const f = (b.filtre === "venus" ? "&clic_le=not.is.null&order=clic_le.desc" : "&order=envoye_le.desc,id.desc")
        + (q ? `&or=(nom.ilike.%22*${encodeURIComponent(q)}*%22,email.ilike.%22*${encodeURIComponent(q)}*%22)` : "");
      return rendre(await sb(`prospection_envois?campagne=eq.skyeco_pro_email&select=nom,email,envoye_le,clic_le,nb_clics${f}${suite}`));
    }
    if (b.action === "sms") { // échanges hors invitations : SMS reçus et SMS partis vers les clients des artisans
      const [recus, auto] = await Promise.all([
        sb("sms_entrants?select=recu_at,de,message&order=recu_at.desc&limit=30"),
        sb("artisan_messages?type=not.in.(appel_lance,appel,note,statut)&select=created_at,type,texte,ok,artisans_clients(entreprise)&order=created_at.desc&limit=30").catch(() => sb("artisan_messages?type=not.in.(appel_lance,appel,note,statut)&select=created_at,type,texte,ok&order=created_at.desc&limit=30")),
      ]);
      return res.json({ ok: true, recus: recus || [], auto: (auto || []).map((x) => ({ le: x.created_at, texte: x.texte, ok: x.ok, entreprise: x.artisans_clients?.entreprise || "" })) });
    }
    if (b.action === "audits")
      return rendre(await sb(`audits_artisans?source=neq.test&select=created_at,entreprise,ville,metier,travaux:resultat->>specialiteNom,rayon_km,mini,maxi,source,inscrit_le,siren${q ? `&entreprise=ilike.*${encodeURIComponent(q)}*` : ""}&order=created_at.desc${suite}`));
    if (b.action === "textes") {
      const m = construireEmail({ id: "exemple", email: "" });
      return res.json({ ok: true, mail: { objet: m.subject, html: m.html }, sms: texteInvitation("[entreprise]", "[lien]") });
    }
    if (b.action === "pause") {
      const cle = PAUSES[b.quoi];
      if (!cle) return res.status(400).json({ ok: false });
      await sb("app_secrets?on_conflict=cle", { method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: JSON.stringify({ cle, valeur: b.valeur ? "1" : "0" }) });
      return res.json({ ok: true });
    }
    if (b.action === "stop") {
      const v = String(b.valeur || "").trim().toLowerCase();
      if (/^[^\s@,()"]+@[^\s@,()"]+\.[a-z]{2,}$/.test(v)) {
        await sb("prospection_stop?on_conflict=email", { method: "POST", prefer: "resolution=ignore-duplicates,return=minimal", body: JSON.stringify({ email: v, source: "suivi" }) });
        await sb(`prospects_paysagiste?email=ilike.${encodeURIComponent(v.replace(/[_%*\\]/g, "\\$&"))}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ opt_out: true, opt_out_date: new Date().toISOString() }) });
        return res.json({ ok: true, message: "C'est noté : " + v + " ne recevra plus de mail." });
      }
      const fin = v.replace(/\D/g, "").slice(-9);
      if (/^[1-9]\d{8}$/.test(fin)) {
        await sb("sms_stop?on_conflict=telephone", { method: "POST", prefer: "resolution=ignore-duplicates,return=minimal", body: JSON.stringify({ telephone: "+33" + fin, source: "suivi" }) });
        return res.json({ ok: true, message: "C'est noté : 0" + fin + " ne recevra plus de SMS." });
      }
      return res.status(400).json({ ok: false, erreur: "Indiquez une adresse mail ou un numéro de portable." });
    }
    return res.status(400).json({ ok: false, erreur: "Action inconnue." });
  } catch (x) {
    console.error("pilote:", x.message);
    return res.status(500).json({ ok: false, erreur: "Chargement impossible, réessayez." });
  }
}
