// artisan-resultats.js — 01/01/2027 : bloc « Est-ce que ça marche ? » de l'espace artisan (onglet Solde).
// Calcul pur, sans réseau : reçoit les données déjà chargées par l'appli, tout est en « crédit » (part comprise).
// Seuls comptent les contacts venus de la pub (jamais ceux ajoutés à la main par l'artisan).
(function (g) {
  var MIN_CONTACTS = 10, JOURS_RELANCE = 14, FINIS = ["signé", "perdu"];

  function bilanResultats(d, maintenant) {
    var t = maintenant || Date.now();
    var pub = (d.contacts || []).filter(function (c) { return c.source !== "ajout manuel"; });
    var signesDevis = {}, montant = 0, avecMontant = {};
    (d.devis || []).forEach(function (x) {
      if (!x.contact_id || !(x.statut === "signé" || x.signe_le)) return;
      signesDevis[x.contact_id] = (signesDevis[x.contact_id] || 0) + (Number(x.total_ht) || 0);
    });
    var signes = pub.filter(function (c) { return c.statut === "signé" || (c.id in signesDevis && c.statut !== "perdu"); });
    signes.forEach(function (c) { if (signesDevis[c.id]) { montant += signesDevis[c.id]; avecMontant[c.id] = 1; } });
    var estSigne = {}; signes.forEach(function (c) { estSigne[c.id] = 1; });
    var attente = pub.filter(function (c) {
      return !estSigne[c.id] && FINIS.indexOf(c.statut) < 0 && t - new Date(c.created_at).getTime() >= JOURS_RELANCE * 86400000;
    }).sort(function (a, b) { return new Date(a.created_at) - new Date(b.created_at); });
    var utilise = Number(d.solde && d.solde.depense) || 0;
    var it = d.artisan && d.artisan.intentions, inutile = null;
    // Chiffre Google sur 30 jours glissants : plus affiché s'il date de plus de 30 jours
    if (it && Number(it.clics) > 0 && it.maj && t - new Date(it.maj).getTime() < 30 * 86400000) {
      inutile = { cout: Number(it.cout_mauvaise) || 0, clics: Number(it.mauvaise) || 0, total: Number(it.clics), exclues: Number(it.exclues) || 0, maj: it.maj };
    }
    return {
      utilise: utilise, contacts: pub.length, signes: signes.length,
      coutChantier: signes.length && utilise ? Math.round(utilise / signes.length * 100) / 100 : null,
      montant: Math.round(montant * 100) / 100, sansMontant: signes.length - Object.keys(avecMontant).length,
      froids: pub.filter(function (c) { return c.note && c.note.niveau === "froid"; }).length,
      attente: attente, inutile: inutile,
      etat: signes.length ? "signe" : !pub.length ? "vide" : pub.length < MIN_CONTACTS ? "tot" : "aucun",
    };
  }

  function htmlResultats(r, euro, esc) {
    var s = function (n, mot) { return n + " " + mot + (n > 1 ? "s" : ""); };
    var jour = function (x) { return new Date(x).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }); };
    if (r.etat === "vide") return '<p>Trop tôt pour le dire : aucun contact reçu pour le moment.</p>';
    var h = '<div class="chiffres">' +
      '<div class="chiffre" style="background:#f7f6f2"><b>' + r.contacts + '</b><span>contact' + (r.contacts > 1 ? "s" : "") + ' pour ' + euro(r.utilise) + ' utilisés</span></div>' +
      '<div class="chiffre" style="background:#f7f6f2"><b>' + r.signes + '</b><span>chantier' + (r.signes > 1 ? "s" : "") + ' signé' + (r.signes > 1 ? "s" : "") + '</span></div></div>';
    if (r.etat === "signe") {
      if (r.coutChantier != null) h += '<p style="margin-top:12px;font-size:17px">Un chantier signé vous a coûté <b>' + euro(r.coutChantier) + '</b>' + (r.signes > 1 ? " en moyenne" : "") + '.</p>';
      if (r.montant) h += '<p style="margin-top:4px;color:var(--ok);font-weight:700">' + euro(r.montant) + ' HT de devis signés</p>';
      if (r.sansMontant) h += '<p class="detail">' + s(r.sansMontant, "chantier") + ' sans montant : devis fait en dehors de l\'appli.</p>';
      if (r.signes < 3) h += '<p class="detail">C\'est un premier repère. Le chiffre devient fiable à partir de 3 chantiers signés.</p>';
    } else if (r.etat === "tot") {
      h += '<p style="margin-top:12px"><b>Trop tôt pour juger.</b> Il faut une dizaine de contacts pour savoir ce que vous coûte un chantier.</p>';
    } else {
      h += '<p style="margin-top:12px"><b>Aucun chantier noté « signé ».</b> Si vous en avez signé un, indiquez-le : vous saurez ce qu\'il vous a coûté.</p>';
    }
    if (r.inutile) h += '<div class="ligne" style="margin-top:10px"><span>Recherches Google hors sujet<div class="detail">' +
      (r.inutile.clics ? s(r.inutile.clics, "clic") + " sur " + r.inutile.total : "Aucun clic inutile") + ", 30 jours au " + jour(r.inutile.maj) +
      (r.inutile.exclues ? ". Recherches bloquées : " + r.inutile.exclues : "") + '</div></span><b>' + euro(r.inutile.cout) + '</b></div>';
    if (r.froids) h += '<div class="ligne"><span>Contacts froids<div class="detail">Trop loin, pas propriétaire ou sans suite</div></span><b>' + r.froids + '</b></div>';
    if (r.attente.length) {
      h += '<p style="margin-top:14px;font-weight:700">Qu\'ont donné ces contacts ?</p><p class="detail">Reçus il y a plus de 2 semaines. Encore en discussion ? Ne touchez à rien.</p>';
      r.attente.slice(0, 3).forEach(function (c) {
        h += '<div class="ligne" style="align-items:center;gap:8px"><span style="min-width:0">' + esc(c.nom || "Sans nom") + '<div class="detail">' + esc(c.travaux || c.commune || "") + " · " + jour(c.created_at) + '</div></span>' +
          '<span style="display:flex;gap:6px;flex:none"><button style="padding:10px 12px;font-size:14px" data-resultat="signé" data-contact="' + esc(c.id) + '">Signé</button>' +
          '<button class="sec" style="padding:10px 12px;font-size:14px" data-resultat="perdu" data-contact="' + esc(c.id) + '">Perdu</button></span></div>';
      });
      if (r.attente.length > 3) h += '<p class="detail">Et ' + s(r.attente.length - 3, "autre") + ' ensuite.</p>';
    }
    return h;
  }
  g.bilanResultats = bilanResultats; g.htmlResultats = htmlResultats;
})(typeof window !== "undefined" ? window : globalThis);
