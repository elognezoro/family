// Médiathèque EduWeb (/mediatheque) : recherche et filtres, lecteur vidéo (version verticale sur
// téléphone tenu droit), invitation à l'abonnement en fin de lecture, calculateur de l'abonnement
// annuel élève. Les cartes sont rendues par le serveur ; ce script les montre ou les cache.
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

  // ─── Recherche, cycle, discipline, rubriques ───
  var rub = '';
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
  document.querySelectorAll('#mtOnglets button').forEach(function (b) {
    b.addEventListener('click', function () {
      rub = b.dataset.rub;
      document.querySelectorAll('#mtOnglets button').forEach(function (z) { z.setAttribute('aria-pressed', String(z === b)); });
      appliquer();
    });
  });

  // ─── Lecteur ───
  var dlg = $('mtDialog'), vid = $('mtVideo'), cur = null;
  var res = function (x) { return x.c.indexOf('TUT-TP-') === 0 ? '<span class="mt-res">🔒 Le TP à faire est réservé aux abonnés</span>' : ''; };
  var prix = function (x) { return x.px ? '<span class="mt-prix"><b>' + F(x.px) + '</b> · abonnement annuel</span>' : ''; };
  function cta(x, classe) {
    var c = 'btn ' + (classe || 'btn--primary') + ' mt-cta';
    if (x.cta === 'participer') return '<a class="' + c + '" target="_blank" rel="noopener" href="' + esc(S) + '">Crée ton compte pour participer</a>';
    if (!x.co) return '';
    return '<a class="' + c + '" target="_blank" rel="noopener" href="' + esc(S) + '">' + esc(x.co === 'un cours' ? 'Abonne-toi à un cours' : 'Abonne-toi : ' + x.co) + '</a>';
  }
  function ouvrir(x) {
    cur = x;
    compteePourCetteOuverture = false;
    var src = x.a === 'P' ? ((window.innerWidth < window.innerHeight && x.v) || x.h || x.v) : '';
    $('mtFin').hidden = true;
    essaiSecours = false;
    vid.hidden = !src;
    if (src) { vid.src = src; } else { vid.removeAttribute('src'); }
    $('mtDt').textContent = x.t;
    $('mtDp').textContent = x.a === 'R' ? 'Cette vidéo est réservée aux élèves-professeurs inscrits à la formation.' : x.p;
    $('mtDa').innerHTML = res(x) + prix(x) + cta(x) + (x.co ? '<a class="btn btn--ghost" href="#abo" data-fermer>Choisir plusieurs cours</a>' : '');
    if (dlg.showModal) dlg.showModal(); else { dlg.setAttribute('open', ''); dlg.classList.add('mt-dialog--secours'); }
    if (src) { var p = vid.play(); if (p && p.catch) p.catch(function () {}); }
  }
  function fermer() {
    if (dlg.close) { dlg.close(); return; }
    dlg.removeAttribute('open'); dlg.classList.remove('mt-dialog--secours');
    vid.pause(); vid.removeAttribute('src'); vid.load(); // navigateur sans <dialog> : pas d'événement « close »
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
  document.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-c]');
    if (b && parCode[b.dataset.c]) { ouvrir(parCode[b.dataset.c]); return; }
    if (e.target.closest('[data-fermer]')) fermer();
  });
  $('mtFermer').addEventListener('click', fermer);
  dlg.addEventListener('close', function () { vid.pause(); vid.removeAttribute('src'); vid.load(); });
  // Clic sur le fond : fermeture
  dlg.addEventListener('click', function (e) { if (e.target === dlg) fermer(); });
  // ─── Compteur de visionnage : une vue quand la lecture a vraiment commencé (3 s) ───
  // Même vidéo, même navigateur : pas de nouvelle vue avant 6 heures (le serveur filtre aussi).
  var compteePourCetteOuverture = false;
  var libelle = function (n) { return n.toLocaleString('fr-FR').replace(/\s/g, '\u00a0') + '\u00a0vue' + (n > 1 ? 's' : ''); };
  function lire(cle) { try { return Number(localStorage.getItem(cle)) || 0; } catch (e) { return 0; } }
  function garder(cle, v) { try { localStorage.setItem(cle, String(v)); } catch (e) { /* navigation privée */ } }
  vid.addEventListener('timeupdate', function () {
    if (!cur || cur.a !== 'P' || compteePourCetteOuverture) return;
    if (vid.currentTime < Math.min(3, (vid.duration || 3) - 0.5)) return;
    compteePourCetteOuverture = true;
    var cle = 'mtVue:' + cur.c;
    if (Date.now() - lire(cle) < 6 * 3600 * 1000) return;
    garder(cle, Date.now());
    var corps = new URLSearchParams({ code: cur.c });
    var envoye = navigator.sendBeacon && navigator.sendBeacon('/mediatheque/vue', corps);
    if (!envoye && window.fetch) fetch('/mediatheque/vue', { method: 'POST', body: corps, keepalive: true }).catch(function () {});
    cur.n = (cur.n || 0) + 1;
    document.querySelectorAll('[data-vues="' + cur.c + '"]').forEach(function (el) { el.lastChild.textContent = ' ' + libelle(cur.n); });
  });
  // Pas de menu « Enregistrer la vidéo sous… »
  vid.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  vid.addEventListener('ended', function () {
    if (!cur || !cur.co) return;
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen();
    var tp = cur.c.indexOf('TUT-TP-') === 0, precis = cur.co !== 'un cours';
    var suite = cur.px ? ', abonnement annuel de ' + F(cur.px) + '.' : ', avec l’abonnement annuel.';
    $('mtFt').textContent = tp ? 'À toi de manipuler !' : 'Tu veux la suite ?';
    $('mtFp').textContent = tp ? 'Le laboratoire virtuel s’ouvre avec l’abonnement annuel : ' + cur.co + (cur.px ? ', ' + F(cur.px) + '.' : '.')
      : precis ? 'Le cours complet t’attend : ' + cur.co + suite
      : 'Choisis tes cours et prends ton abonnement annuel en quelques minutes.';
    $('mtFa').innerHTML = cta(cur, 'btn--amber');
    $('mtFin').hidden = false;
  });
  $('mtRevoir').addEventListener('click', function () { $('mtFin').hidden = true; vid.currentTime = 0; vid.play(); });

  // ─── Calculateur de l'abonnement annuel élève ───
  var P1 = ['CP1', 'CP2', 'CE1', 'CE2', 'CM1', 'CM2'], C1 = ['6e', '5e', '4e', '3e'];
  var C2 = [['2nde', ['A', 'C']], ['1re', ['A1', 'A2', 'C', 'D']], ['Terminale', ['A1', 'A2', 'C', 'D']]]
    .reduce(function (l, nz) { return l.concat(nz[1].map(function (s) { return nz[0] + ' ' + s; })); }, []);
  [['Primaire', P1], ['Secondaire, 1er cycle', C1], ['Secondaire, 2nd cycle, par série', C2]].forEach(function (g) {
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
})();
