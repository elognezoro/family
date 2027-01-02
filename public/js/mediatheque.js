// Médiathèque EduWeb (/mediatheque) : recherche et filtres, lecteur vidéo (version verticale sur
// téléphone tenu droit), invitation à l'abonnement en fin de lecture, calculateur de l'abonnement
// annuel élève. Les cartes sont rendues par le serveur ; ce script les montre ou les cache.
// Adresses de partage : chaque rubrique (/mediatheque/<rubrique>) et chaque vidéo
// (/mediatheque/video/<code>-<titre>) a la sienne ; la barre d'adresse suit la rubrique choisie et la
// vidéo ouverte (sans ajouter de pas à l'historique), et les boutons « Partager » donnent ces adresses.
(function () {
  var D = JSON.parse(document.getElementById('mtDonnees').textContent || '[]');
  var CFG = window.MEDIATHEQUE || {};
  var S = CFG.inscription;
  var T = CFG.tarifs || { primaire: 15000, cycle1: 5000, cycle2: 10000 };
  var $ = function (id) { return document.getElementById(id); };
  var parCode = {};
  D.forEach(function (x) { parCode[x.c] = x; });
  var F = function (n) { return n.toLocaleString('fr-FR').replace(/\s/g, '\u00a0') + '\u00a0FCFA'; };
  var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); };
  var nu = function (s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, "'").toLowerCase(); };

  // ─── Adresse de la page (partage) ───
  var TITRE = CFG.titre || document.title;
  // Base des liens partagés, donnée par le serveur (family.eduweb.ci), jamais l'adresse technique du site
  var ORIGINE = CFG.base || location.origin;
  function remplacerAdresse(u) {
    if (!u || !window.history || !history.replaceState || location.pathname + location.search === u) return;
    try { history.replaceState(history.state, '', u); } catch (e) { /* adresse refusée : on garde l'actuelle */ }
  }
  var ongletActif = function () { return document.querySelector('#mtOnglets button[aria-pressed="true"]'); };
  var adresseOnglet = function () { var b = ongletActif(); return (b && b.dataset.url) || '/mediatheque'; };
  var titreOnglet = function () { var b = ongletActif(); return (b && b.dataset.titre) || TITRE; };

  // ─── Recherche, cycle, discipline, rubriques ───
  var rub = ongletActif() ? ongletActif().dataset.rub : '';
  function appliquer() {
    var mots = nu($('mtQ').value.trim()).split(/\s+/).filter(Boolean);
    var cy = $('mtCycle').value, di = $('mtDisc').value, n = 0;
    document.querySelectorAll('.mt-rubrique').forEach(function (sec) {
      var vus = 0;
      sec.querySelectorAll('.mt-carte').forEach(function (carte) {
        var x = parCode[carte.dataset.c];
        var ok = x && (!rub || sec.dataset.rub === rub) && (!cy || x.y === cy) && (!di || x.d === di) &&
          mots.every(function (w) { return nu([x.t, x.p, x.co, x.d, x.c].join(' ')).indexOf(w) >= 0; });
        carte.hidden = !ok;
        if (ok) { vus++; n++; }
      });
      // Catégories et niveaux (« Visite une leçon complète ») : cachés s'ils n'ont plus de carte affichée
      sec.querySelectorAll('[data-bloc]').forEach(function (b) { b.hidden = !b.querySelector('.mt-carte:not([hidden])'); });
      sec.hidden = !vus;
    });
    $('mtNb').textContent = n ? n + (n > 1 ? ' vidéos' : ' vidéo') : 'Aucune vidéo ne correspond. Essaie un autre mot ou choisis « Tout ».';
    $('mtVide').hidden = true;
    // Bloc d'offre : juste après la première rubrique affichée, jamais entre les filtres et les résultats
    var offre = document.querySelector('.mt-offre');
    var premiere = document.querySelector('.mt-rubrique:not([hidden]):not([data-rub="ANN"])') || document.querySelector('.mt-rubrique:not([hidden])');
    if (offre) { if (premiere) premiere.after(offre); else $('mtListe').appendChild(offre); }
  }
  ['mtQ', 'mtCycle', 'mtDisc'].forEach(function (id) { $(id).addEventListener('input', appliquer); });
  function choisirRubrique(b) {
    rub = b.dataset.rub;
    document.querySelectorAll('#mtOnglets button').forEach(function (z) { z.setAttribute('aria-pressed', String(z === b)); });
    appliquer();
    remplacerAdresse(b.dataset.url);
    if (!estOuvert()) document.title = b.dataset.titre || TITRE;
  }
  document.querySelectorAll('#mtOnglets button').forEach(function (b) {
    b.addEventListener('click', function () { choisirRubrique(b); });
  });

  // ─── Partage : menu de partage du téléphone, sinon lien copié ───
  function signaler(bouton, texte) {
    if (!bouton) return;
    // Annonce aussi pour les lecteurs d'écran (zone du lecteur quand il est ouvert : le reste est inerte)
    var zone = $(estOuvert() ? 'mtAnnonceDlg' : 'mtAnnonce');
    if (zone) { zone.textContent = ''; setTimeout(function () { zone.textContent = texte; }, 50); }
    if (!bouton.dataset.libelle) bouton.dataset.libelle = bouton.innerHTML;
    bouton.textContent = texte;
    clearTimeout(bouton._minuterie);
    bouton._minuterie = setTimeout(function () { bouton.innerHTML = bouton.dataset.libelle; }, 2500);
  }
  function copier(lien, bouton) {
    var secours = function () { window.prompt('Copie ce lien :', lien); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(lien).then(function () { signaler(bouton, 'Lien copié ✓'); }, secours);
    } else secours();
  }
  function partager(adresse, titre, bouton) {
    var lien = ORIGINE + adresse;
    if (navigator.share) {
      navigator.share({ title: titre, text: titre, url: lien }).catch(function (e) { if (!e || e.name !== 'AbortError') copier(lien, bouton); });
      return;
    }
    copier(lien, bouton);
  }

  // ─── Lecteur ───
  var dlg = $('mtDialog'), vid = $('mtVideo'), cur = null;
  // Lecteur ouvert : <dialog> natif (dlg.open) ou lecteur de secours (attribut « open »)
  var estOuvert = function () { return !!dlg.open || dlg.hasAttribute('open'); };
  var res = function (x) { return x.c.indexOf('TUT-TP-') === 0 ? '<span class="mt-res">🔒 Le TP à faire est réservé aux abonnés</span>' : ''; };
  var prix = function (x) { return x.px ? '<span class="mt-prix"><b>' + F(x.px) + '</b> · abonnement annuel</span>' : ''; };
  // Bouton d'abonnement : le bloc de la carte de la vidéo, repris tel quel (un seul modèle, views/mediatheque.ejs) ;
  // court : sans les trois étapes (écran de fin)
  function cta(x, classe, court) {
    var bloc = document.querySelector('.mt-carte[data-c="' + x.c + '"] .mt-abo');
    if (bloc) {
      var copie = bloc.cloneNode(true);
      if (court) copie.querySelectorAll('.mt-abo__etapes').forEach(function (e) { e.parentNode.removeChild(e); });
      if (classe) copie.querySelectorAll('.btn--primary').forEach(function (e) { e.classList.remove('btn--primary'); e.classList.add(classe); });
      return copie.outerHTML;
    }
    var c = 'btn ' + (classe || 'btn--primary') + ' mt-cta';
    if (x.cta === 'participer') return '<a class="' + c + '" target="_blank" rel="noopener" href="' + esc(S) + '">Crée ton compte pour participer</a>';
    if (!x.co) return '';
    return '<a class="' + c + '" target="_blank" rel="noopener" href="' + esc(S) + '">' + esc(x.co === 'un cours' ? 'Abonne-toi à un cours' : 'Abonne-toi : ' + x.co) + '</a>';
  }
  function ouvrir(x) {
    cur = x;
    nouvelleOuverture(x);
    var src = x.a === 'P' ? ((window.innerWidth < window.innerHeight && x.v) || x.h || x.v) : '';
    $('mtFin').hidden = true;
    essaiSecours = false;
    vid.hidden = !src;
    if (src) { vid.src = src; } else { vid.removeAttribute('src'); }
    $('mtDt').textContent = x.t;
    // Compteur de visionnage de la vidéo ouverte (mis à jour avec ceux des cartes quand la vue est comptée)
    var dv = $('mtDv');
    dv.hidden = x.a !== 'P';
    dv.dataset.vues = x.a === 'P' ? x.c : '';
    if (x.a === 'P') dv.lastChild.textContent = ' ' + libelle(x.n || 0);
    $('mtDp').textContent = x.a === 'R' ? 'Cette vidéo est réservée aux élèves-professeurs inscrits à la formation.' : x.p;
    $('mtDa').innerHTML = res(x) + prix(x) + cta(x) + (x.co ? '<a class="btn btn--ghost" href="#abo" data-fermer>Choisir plusieurs cours</a>' : '');
    // Partage : seulement une vidéo ouverte au public, avec son adresse
    var partageable = x.a === 'P' && x.u;
    $('mtPartage').hidden = !partageable;
    if (partageable) $('mtWhatsApp').href = 'https://wa.me/?text=' + encodeURIComponent(x.t + ' — ' + ORIGINE + x.u);
    if (x.i) vid.poster = x.i; else vid.removeAttribute('poster');
    if (!estOuvert()) { if (dlg.showModal) dlg.showModal(); else { dlg.setAttribute('open', ''); dlg.classList.add('mt-dialog--secours'); } }
    if (partageable) { remplacerAdresse(x.u); document.title = x.t + ' — Médiathèque EduWeb'; }
    if (src) { var p = vid.play(); if (p && p.catch) p.catch(function () {}); }
  }
  // Lecteur fermé : l'adresse et le titre redeviennent ceux de la rubrique affichée
  function apresFermeture() {
    if (location.pathname.indexOf('/mediatheque/video/') === 0) remplacerAdresse(adresseOnglet());
    document.title = titreOnglet();
  }
  function fermer() {
    apresFermeture();
    if (dlg.close) { dlg.close(); return; }
    dlg.removeAttribute('open'); dlg.classList.remove('mt-dialog--secours');
    finSeance(); vid.pause(); vid.removeAttribute('src'); vid.load(); // navigateur sans <dialog> : pas d'événement « close »
  }
  // Fichier introuvable ou illisible : l'autre format s'il existe, sinon un message (jamais un lecteur muet)
  var essaiSecours = false;
  vid.addEventListener('error', function () {
    if (!cur || !vid.getAttribute('src')) return;
    var autre = vid.getAttribute('src') === cur.v ? cur.h : cur.v;
    if (!essaiSecours && autre) { essaiSecours = true; vid.src = autre; var p = vid.play(); if (p && p.catch) p.catch(function () {}); return; }
    vid.hidden = true;
    $('mtDp').textContent = 'Cette vidéo est momentanément indisponible. Recharge la page dans quelques minutes.';
  });
  // Un clic simple sur un lien de vidéo ou de rubrique reste sur la page ; Ctrl/Cmd/Maj-clic ou clic du
  // milieu : le navigateur ouvre l'adresse dans un nouvel onglet, comme tout lien
  var clicSimple = function (e) { return e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey; };
  document.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-c]');
    if (b && parCode[b.dataset.c]) { ouvrir(parCode[b.dataset.c]); return; }
    var lien = e.target.closest('a[data-c]');
    if (lien && parCode[lien.dataset.c] && clicSimple(e)) { e.preventDefault(); ouvrir(parCode[lien.dataset.c]); return; }
    var lienRub = e.target.closest('a[data-rub-lien]');
    if (lienRub && clicSimple(e)) {
      var onglet = document.querySelector('#mtOnglets button[data-rub="' + lienRub.dataset.rubLien + '"]');
      if (onglet) {
        e.preventDefault();
        choisirRubrique(onglet);
        var sec = document.querySelector('.mt-rubrique[data-rub="' + lienRub.dataset.rubLien + '"]');
        if (sec && sec.scrollIntoView) sec.scrollIntoView({ block: 'start' });
      }
      return;
    }
    var p = e.target.closest('[data-partage]');
    if (p) { partager(p.dataset.partage, p.dataset.titre || document.title, p); return; }
    if (e.target.closest('[data-fermer]')) fermer();
  });
  $('mtFermer').addEventListener('click', fermer);
  $('mtPartager').addEventListener('click', function () { if (cur && cur.u) partager(cur.u, cur.t + ' — Médiathèque EduWeb', $('mtPartager')); });
  // Événement « close » (différé) : rien si le lecteur a été rouvert entre-temps (Retour puis Avance rapides)
  dlg.addEventListener('close', function () { if (dlg.open) return; apresFermeture(); finSeance(); vid.pause(); vid.removeAttribute('src'); vid.load(); });
  // Clic sur le fond : fermeture
  dlg.addEventListener('click', function (e) { if (e.target === dlg) fermer(); });
  // ─── Compteur de visionnage : une vue après 3 s de lecture réelle (avancer la barre ne compte pas) ───
  // Même vidéo, même navigateur : pas de nouvelle vue avant 6 heures (le serveur filtre aussi). Le repère de
  // 6 h est posé à l'envoi (page quittée avant la réponse : pas de seconde vue) et retiré si le serveur refuse
  // ou ne répond pas ; le nombre affiché n'augmente que si le serveur a compté la vue (réponse 204).
  var compteePourCetteOuverture = false, joue = 0, dernierT = null;
  function nouvelleOuverture(x) { compteePourCetteOuverture = false; joue = 0; dernierT = null; nouvelleSeance(x); }
  var libelle = function (n) { return n.toLocaleString('fr-FR').replace(/\s/g, '\u00a0') + '\u00a0vue' + (n > 1 ? 's' : ''); };
  // Repères gardés par le navigateur ; stockage refusé (navigation privée) ou plein : gardés pour cette page
  var memoire = {};
  function lireTexte(cle) {
    try { var v = localStorage.getItem(cle); if (v !== null) return v; } catch (e) { /* navigation privée */ }
    return Object.prototype.hasOwnProperty.call(memoire, cle) ? memoire[cle] : null;
  }
  function lire(cle) { return Number(lireTexte(cle)) || 0; }
  function garder(cle, v) {
    memoire[cle] = String(v);
    try { localStorage.setItem(cle, String(v)); } catch (e) { try { localStorage.removeItem(cle); } catch (e2) { /* navigation privée */ } }
  }
  function oublier(cle) { delete memoire[cle]; try { localStorage.removeItem(cle); } catch (e) { /* navigation privée */ } }
  // Identifiant aléatoire de ce navigateur : distingue les élèves d'une même adresse internet (jamais enregistré)
  var idNavigateur = (function () {
    try {
      var id = localStorage.getItem('mtNav');
      if (!/^[a-z0-9]{8,32}$/.test(id || '')) { id = (Math.random().toString(36) + Math.random().toString(36)).replace(/[^a-z0-9]/g, '').slice(0, 20); localStorage.setItem('mtNav', id); }
      return id;
    } catch (e) { return ''; }
  })();
  ['seeking', 'play', 'waiting', 'pause'].forEach(function (type) { vid.addEventListener(type, function () { dernierT = null; }); });
  vid.addEventListener('timeupdate', function () {
    if (!cur || cur.a !== 'P') return;
    if (!vid.paused && !vid.seeking) {
      var t = vid.currentTime;
      if (dernierT !== null && t - dernierT > 0 && t - dernierT < 2) joue += t - dernierT;
      dernierT = t;
    }
    if (compteePourCetteOuverture || joue < Math.min(3, (vid.duration || 3) - 0.5)) return;
    compteePourCetteOuverture = true;
    var x = cur, cle = 'mtVue:' + x.c;
    if (Date.now() - lire(cle) < 6 * 3600 * 1000) {
      if (seance && seance.x === x && !seance.id) reprendreVue(seance); // vue comptée entre-temps par un autre onglet
      return;
    }
    // Repère de la vue : toujours différent de celui de la vue précédente (il sert aussi à reconnaître sa séance)
    var marque = Date.now();
    try { var prec = JSON.parse(lireTexte('mtSeance:' + x.c) || 'null'); if (prec && prec.m >= marque) marque = prec.m + 1; } catch (e) { /* repère abîmé */ }
    garder(cle, marque);
    var comptee = function () {
      x.n = (x.n || 0) + 1;
      document.querySelectorAll('[data-vues="' + x.c + '"]').forEach(function (el) { el.lastChild.textContent = ' ' + libelle(x.n); });
    };
    // La séance passe sur cette nouvelle vue, sous un identifiant choisi ici : connu tout de suite, même si la
    // page est rechargée ou la vidéo rouverte avant la réponse
    var s = seance && seance.x === x ? seance : null;
    if (s) nouvelleVue(s, marque);
    var refusee = function () {
      oublier(cle);
      if (s && s.m === marque) { oublier('mtSeance:' + x.c); [s, seance].forEach(function (o) { if (o && o.m === marque) o.id = null; }); }
    };
    var corps = new URLSearchParams({ code: x.c, n: idNavigateur, f: x.v && vid.currentSrc === x.v ? 'V' : 'H', s: s ? s.source : 'site' });
    if (s && s.id) corps.set('v', s.id);
    if (tabletteBureau) corps.set('a', 'tablette');
    if (window.fetch) {
      // 204 : vue comptée ; 202 : non comptée
      fetch('/mediatheque/vue', { method: 'POST', body: corps, keepalive: true, credentials: 'same-origin' })
        .then(function (r) {
          if (r.status !== 204) { refusee(); return; }
          comptee();
          // Ligne créée : le temps déjà envoyé a pu arriver avant elle ; renvoyé une fois
          var t = seance && seance.m === marque ? seance : s;
          if (t && t.id && t.m === marque && t.envoye > 0) { t.envoye = 0; t.couvertEnvoye = 0; envoyerDuree(t); }
        })
        .catch(refusee); // réseau : la vue sera renvoyée à la prochaine ouverture
    } else if (navigator.sendBeacon && navigator.sendBeacon('/mediatheque/vue', corps)) {
      comptee(); // navigateur ancien : pas de réponse à lire
    } else {
      refusee();
    }
  });
  // ─── Statistiques (demande de l'utilisateur, 2 janvier 2027) : temps réellement regardé de la vue comptée ───
  // Une séance par ouverture du lecteur : secondes jouées (avances rapides exclues, passages revus compris) et
  // secondes distinctes de la vidéo vues, envoyées toutes les 30 s, à la pause, à la fin, à la fermeture et quand
  // la page est quittée. Identifiant de la vue choisi par la page quand la vue est comptée ; même vue rouverte
  // (moins de 6 h, même après rechargement ou dans un autre onglet) : la même ligne continue de croître (repère
  // « mtSeance:<code> », lié au repère « mtVue:<code> » de la vue, mis à jour à chaque envoi).
  var seance = null, seances = 0, MAX_SECONDES = 4 * 3600, SIX_HEURES = 6 * 3600 * 1000;
  var arriveeExterne = (function () { try { return !document.referrer || new URL(document.referrer).origin !== location.origin; } catch (e) { return true; } })();
  // Tablette qui demande le site pour ordinateur (iPad récent : « Macintosh » ; grande tablette Android dans Chrome :
  // « X11; Linux ») : tactile, avec un grand écran (iPhone en « site pour ordinateur » : non)
  var tabletteBureau = (function () {
    try { var e = window.screen || {}; return /Macintosh|X11; Linux/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 && Math.min(e.width || 0, e.height || 0) >= 600; } catch (e) { return false; }
  })();
  function nouvelId() {
    var a = '';
    try { var b = new Uint8Array(24); window.crypto.getRandomValues(b); for (var i = 0; i < b.length; i++) a += (b[i] % 36).toString(36); } catch (e) { /* navigateur ancien */ }
    while (a.length < 24) a += Math.random().toString(36).slice(2);
    return 'v' + a.slice(0, 24);
  }
  function lireSeance(x) {
    try {
      var o = JSON.parse(lireTexte('mtSeance:' + x.c) || 'null');
      // Même vue seulement : repère de la vue inchangé et de moins de 6 h
      return o && /^[a-z0-9]{10,40}$/.test(o.id) && o.m === lire('mtVue:' + x.c) && Date.now() - o.m < SIX_HEURES ? o : null;
    } catch (e) { return null; }
  }
  function fusionner(vu, c) { String(c || '').slice(0, MAX_SECONDES).split('').forEach(function (b, i) { if (b === '1') vu[i] = 1; }); }
  function compter(vu) { var n = 0; for (var i = 0; i < vu.length; i++) if (vu[i]) n++; return n; }
  // Met en commun avec le repère (autre onglet, ouverture précédente) : temps ajouté, secondes vues réunies
  function synchroniser(s) {
    var o = lireSeance(s.x);
    if (o && o.id === s.id) { s.total = Math.max(s.total, Number(o.s) || 0); fusionner(s.vu, o.c); }
    s.total = Math.min(MAX_SECONDES, s.total + s.attente); s.attente = 0;
    s.couvert = compter(s.vu);
    // Repère réécrit seulement si cette séance est celle de la vue en cours (un onglet resté sur une vue plus
    // ancienne ou refusée n'écrase pas le repère de la nouvelle)
    if (lire('mtVue:' + s.x.c) !== s.m || Date.now() - s.m >= SIX_HEURES) return;
    var c = '';
    for (var i = 0; i < s.vu.length; i++) c += s.vu[i] ? '1' : '0';
    garder('mtSeance:' + s.x.c, JSON.stringify({ id: s.id, m: s.m, s: Math.round(s.total * 100) / 100, c: c }));
  }
  function nouvelleSeance(x) {
    finSeance();
    seances++;
    // Arrivée par un lien partagé : la vidéo de l'adresse, ouverte d'elle-même, par un visiteur venu d'ailleurs
    var s = seance = { x: x, id: null, m: 0, total: 0, attente: 0, vu: [], ici: [], iciSec: 0, couvert: 0, envoye: 0, couvertEnvoye: 0, dernier: null,
      source: seances === 1 && x && x.c === CFG.video && arriveeExterne ? 'lien' : 'site' };
    var o = x && x.a === 'P' ? lireSeance(x) : null;
    if (o) {
      s.id = o.id; s.m = o.m; s.total = s.envoye = Math.min(MAX_SECONDES, Math.max(0, Number(o.s) || 0));
      fusionner(s.vu, o.c); s.couvert = s.couvertEnvoye = compter(s.vu);
    }
  }
  // Vue comptée pendant cette séance : nouvel identifiant, seules les secondes de cette ouverture lui reviennent
  function nouvelleVue(s, marque) {
    s.id = nouvelId(); s.m = marque;
    s.total = 0; s.attente = s.iciSec; s.vu = s.ici.slice(); s.envoye = 0; s.couvertEnvoye = 0;
    synchroniser(s);
  }
  // Séance sans vue (ouverte avant que la vue soit comptée dans un autre onglet) : elle rejoint cette vue
  function reprendreVue(s) {
    var o = lireSeance(s.x);
    if (!o) return;
    s.id = o.id; s.m = o.m; s.total = 0; s.envoye = 0; s.couvertEnvoye = 0;
    synchroniser(s);
  }
  function envoyerDuree(s) {
    if (!s || !s.id) return;
    synchroniser(s);
    if (s.total - s.envoye < 1 && s.couvert <= s.couvertEnvoye) return;
    s.envoye = s.total; s.couvertEnvoye = s.couvert;
    var corps = new URLSearchParams({ id: s.id, s: String(Math.round(s.total)), p: String(s.couvert) });
    if (!(navigator.sendBeacon && navigator.sendBeacon('/mediatheque/vue/duree', corps)) && window.fetch) {
      fetch('/mediatheque/vue/duree', { method: 'POST', body: corps, keepalive: true, credentials: 'same-origin' }).catch(function () {});
    }
  }
  function finSeance() { if (seance) { seance.dernier = null; envoyerDuree(seance); } }
  vid.addEventListener('timeupdate', function () {
    var s = seance;
    if (!s || s.x !== cur || cur.a !== 'P' || vid.paused || vid.seeking) return;
    var t = vid.currentTime;
    if (s.dernier !== null && t - s.dernier > 0 && t - s.dernier < 2) {
      s.attente += t - s.dernier; s.iciSec += t - s.dernier;
      for (var i = Math.floor(s.dernier); i < Math.min(Math.ceil(t), MAX_SECONDES); i++) { s.ici[i] = 1; if (!s.vu[i]) { s.vu[i] = 1; s.couvert++; } }
    }
    s.dernier = t;
    if (s.total + s.attente - s.envoye >= 30) envoyerDuree(s);
  });
  ['seeking', 'play', 'waiting'].forEach(function (type) { vid.addEventListener(type, function () { if (seance) seance.dernier = null; }); });
  vid.addEventListener('pause', finSeance);
  vid.addEventListener('ended', finSeance);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') envoyerDuree(seance); });
  window.addEventListener('pagehide', function () { envoyerDuree(seance); });
  // Pas de menu « Enregistrer la vidéo sous… »
  vid.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  // Protection des contenus (demande de l'utilisateur, 2 janvier 2027) : ni menu « Enregistrer l'image »,
  // ni glisser-déposer des vignettes et des vidéos
  ['contextmenu', 'dragstart'].forEach(function (type) {
    document.querySelector('.mediatheque').addEventListener(type, function (e) {
      var el = e.target.nodeType === 1 ? e.target : e.target.parentElement; // sélection de texte glissée : nœud texte
      if (el && el.closest('img, video')) e.preventDefault();
    });
  });
  vid.addEventListener('ended', function () {
    if (!cur || !cur.co) return;
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen();
    var tp = cur.c.indexOf('TUT-TP-') === 0, precis = cur.co !== 'un cours';
    var suite = cur.px ? ', abonnement annuel de ' + F(cur.px) + '.' : ', avec l’abonnement annuel.';
    $('mtFt').textContent = tp ? 'À toi de manipuler !' : 'Tu veux la suite ?';
    $('mtFp').textContent = tp ? 'Le laboratoire virtuel s’ouvre avec l’abonnement annuel : ' + cur.co + (cur.px ? ', ' + F(cur.px) + '.' : '.')
      : precis ? 'Le cours complet t’attend : ' + cur.co + suite
      : 'Choisis tes cours et prends ton abonnement annuel en quelques minutes.';
    $('mtFa').innerHTML = cta(cur, 'btn--amber', true);
    $('mtFin').hidden = false;
  });
  $('mtRevoir').addEventListener('click', function () { $('mtFin').hidden = true; vid.currentTime = 0; vid.play(); });

  // ─── Calculateur de l'abonnement annuel élève ───
  // Primaire : seuls les niveaux qui ont des contenus (Maternelle, CP1 et CP2 à venir, consigne de l'utilisateur)
  var P1 = ['CE1', 'CE2', 'CM1', 'CM2'], C1 = ['6e', '5e', '4e', '3e'];
  var C2 = [['2nde', ['A', 'C']], ['1re', ['A1', 'A2', 'C', 'D']], ['Terminale', ['A1', 'A2', 'C', 'D']]]
    .reduce(function (l, nz) { return l.concat(nz[1].map(function (s) { return nz[0] + ' ' + s; })); }, []);
  [['Primaire, du CE1 au CM2', P1], ['Secondaire, 1er cycle', C1], ['Secondaire, 2nd cycle, par série', C2]].forEach(function (g) {
    var og = document.createElement('optgroup');
    og.label = g[0];
    g[1].forEach(function (n) { og.appendChild(new Option(n, n)); });
    $('mtNiv').appendChild(og);
  });
  $('mtNiv').value = '6e';
  var prim = function (n) { return /^C[PEM]/.test(n); };
  var second = function (n) { return /^(2nde|1re|Term)/.test(n); };
  function disc(n) {
    if (prim(n)) return ['Toutes les disciplines du ' + n];
    var l = ['Français', 'Mathématiques', 'Anglais'];
    if (n.indexOf('Terminale A') !== 0) l.push('Physique-Chimie');
    l.push('SVT', 'Histoire-Géographie');
    if (['6e', '5e'].indexOf(n) < 0) l.push('Allemand');
    if (/^(1re|Term)/.test(n)) l.push('Philosophie');
    return l;
  }
  function ds() {
    var n = $('mtNiv').value;
    var coches = {};
    document.querySelectorAll('#mtDs :checked').forEach(function (z) { coches[z.value] = true; });
    $('mtDs').innerHTML = disc(n).map(function (d) {
      return '<label><input type="checkbox" value="' + esc(d) + '"' + (coches[d] || prim(n) ? ' checked' : '') + '> ' + esc(d) + '</label>';
    }).join('');
    pr();
  }
  function pr() {
    var v = $('mtNiv').value, n = document.querySelectorAll('#mtDs :checked').length;
    $('mtNc').textContent = !n ? (prim(v) ? 'Coche le cours' : 'Coche tes disciplines') : prim(v) ? 'Le cours du ' + v : n + ' cours';
    $('mtPx').textContent = n ? F(prim(v) ? T.primaire : n * (second(v) ? T.cycle2 : T.cycle1)) : '';
  }
  $('mtNiv').addEventListener('change', ds);
  $('mtDs').addEventListener('change', pr);
  ds();
  appliquer();
  // Adresse d'une vidéo : le lecteur s'ouvre sur elle
  if (CFG.video && parCode[CFG.video]) ouvrir(parCode[CFG.video]);

  // Retour / Avance du navigateur (entrées « #abo » de la page) : l'écran suit l'adresse
  var codeDeChemin = function (p) {
    var m = /^\/mediatheque\/video\/([a-z]+(?:-[a-z]+)?-\d{2})(?!\d)/i.exec(p);
    return m ? m[1].toUpperCase() : '';
  };
  window.addEventListener('popstate', function () {
    var chemin = location.pathname.replace(/(.)\/+$/, '$1'); // « /mediatheque/capsules/ » = « /mediatheque/capsules »
    var code = codeDeChemin(chemin);
    if (code && parCode[code]) { ouvrir(parCode[code]); return; }
    // D'abord la rubrique de l'adresse (l'adresse ne change pas), puis la fermeture du lecteur
    var onglet = document.querySelector('#mtOnglets button[data-url="' + chemin.replace(/"/g, '') + '"]')
      || document.querySelector('#mtOnglets button[data-rub=""]');
    if (onglet && onglet !== ongletActif()) choisirRubrique(onglet);
    if (estOuvert()) fermer();
  });
})();
