// Médiathèque EduWeb (/mediatheque) : règles de l'utilisateur vérifiées sur le catalogue et la page.
// - vidéos ouvertes à tous, TP interactifs réservés aux abonnés (aucun lien vers un TP) ;
// - atelier des élèves-professeurs jamais publié ; pas de lecteur vide ;
// - visites de leçon complète visibles tout de suite ; parution datée (12 h GMT) sans adresse de fichier avant ;
// - « abonnement annuel », bouton d'inscription, « © EduWeb – reproduction interdite », pas de
//   téléchargement, aucune mention d'IA ni de lien Drive.
// Exécution : npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const ejs = require('ejs');
const data = require('../data/mediatheque');
const mt = require('../services/mediatheque');

// Un fichier en ligne pour chaque vidéo publique du catalogue, sauf CAP-07 et CAP-08 (en attente)
const MEDIAS = {};
data.VIDEOS.forEach((v) => { if (!['CAP-07', 'CAP-08'].includes(v.code)) MEDIAS[v.code] = { H: `https://blob.test/${v.code}_H-x.mp4`, V: `https://blob.test/${v.code}_V-x.mp4` }; });
const codes = (liste) => liste.map((v) => v.code);
const d = (iso) => new Date(iso);

test('catalogue : la vidéo des jeux est gardée et disparaît après son dernier rendez-vous', () => {
  const tous = codes(data.VIDEOS);
  assert.ok(tous.includes('TUT-TP-03') && tous.includes('ANN-02'));
  const jeux = (quand) => codes(mt.visibles(d(quand), MEDIAS)).includes('ANN-02');
  assert.equal(jeux('2027-06-05T23:59:00Z'), true, 'samedi 5 juin : dernier rendez-vous');
  assert.equal(jeux('2027-06-06T00:00:00Z'), false, 'calendrier passé : la fiche n’est plus affichée');
  assert.equal(new Set(tous).size, tous.length, 'codes uniques');
  data.VIDEOS.forEach((v) => assert.ok(data.RUBRIQUES.some((r) => v.code.startsWith(r.prefixe + '-')), v.code + ' sans rubrique'));
});

// Parution datée (publieLe) : mécanisme gardé pour l'avenir, vérifié avec l'ancien calendrier des visites
// de leçon (chacune à sa date, 12 h GMT), remplacé le 2 janvier 2027 par une parution immédiate
const CALENDRIER = {
  'PUB-LEC-01': '2027-01-07', 'PUB-LEC-03': '2027-01-11', 'PUB-LEC-07': '2027-01-18', 'PUB-LEC-04': '2027-01-21',
  'PUB-LEC-02': '2027-01-23', 'PUB-LEC-06': '2027-01-26', 'PUB-LEC-08': '2027-01-28', 'PUB-LEC-05': '2027-01-30',
};
// Les visites ajoutées après ce calendrier (PUB-LEC-09…) sont repoussées très loin pendant ces tests : la rubrique
// reste vide avant la première date, comme avec l'ancien calendrier
async function avecCalendrier(fn) {
  const avant = data.VIDEOS.map((v) => [v, v.publieLe]);
  data.VIDEOS.forEach((v) => {
    if (CALENDRIER[v.code]) v.publieLe = CALENDRIER[v.code] + 'T12:00:00Z';
    else if (v.code.startsWith('PUB-LEC-')) v.publieLe = '2099-01-01T12:00:00Z';
  });
  try { return await fn(); } finally { avant.forEach(([v, p]) => { if (p === undefined) delete v.publieLe; else v.publieLe = p; }); }
}

test('visites de leçon complète : visibles dès le 2 janvier 2027 (demande de l’utilisateur)', async () => {
  const JOUR = d('2027-01-02T12:00:00Z');
  const l = mt.visibles(JOUR, MEDIAS);
  const lecons = l.filter((v) => v.code.startsWith('PUB-LEC'));
  assert.deepEqual(codes(lecons), ['PUB-LEC-01', 'PUB-LEC-02', 'PUB-LEC-03', 'PUB-LEC-04', 'PUB-LEC-05', 'PUB-LEC-06', 'PUB-LEC-07', 'PUB-LEC-08', 'PUB-LEC-09']);
  assert.deepEqual(data.VIDEOS.filter((v) => v.code.startsWith('PUB-LEC-') && v.publieLe).map((v) => v.code), [], 'aucune visite de leçon datée (publieLe reste possible pour les autres vidéos)');
  assert.ok(lecons.every((v) => v.acces === 'P' && v.cours && v.prix > 0 && v.h && v.v), 'accès libre, abonnement au cours, deux formats');
  // Rubrique renommée (choix de l'utilisateur), à sa place juste après « Actualités »
  assert.equal(mt.cible(l, { rub: 'visite-une-lecon-complete' }, JOUR).rubrique.titre, 'Visite une leçon complète');
  for (const ancienne of ['lecons-filmees', 'Lecons-Filmees']) {
    assert.deepEqual(mt.cible(l, { rub: ancienne }, JOUR), { rediriger: '/mediatheque/visite-une-lecon-complete', statut: 301 }, 'adresse annoncée le 1er janvier : ' + ancienne);
  }
  assert.equal(mt.avantLecture({ rub: 'lecons-filmees' }, JOUR), undefined);
  const page = await rendre('2027-01-02T12:00:00Z');
  assert.deepEqual(titresRubriques(page).slice(0, 2), ['Actualités', 'Visite une leçon complète']);
  for (const v of lecons) {
    const carte = page.slice(page.indexOf('<article class="mt-carte" data-c="' + v.code + '"'));
    assert.match(carte.slice(0, carte.indexOf('</article>')), new RegExp('>Abonne-toi : ' + v.cours + '</a>'), v.code + ' : bouton d’abonnement sur sa carte');
  }
  assert.equal(mt.aLaUne(l).video.code, 'PUB-LEC-04', 'à la une : la visite de la leçon de PC 3e');
  assert.equal(mt.apercuAccueil(JOUR).videos[0].code, 'PUB-LEC-04', 'accueil : en tête du bandeau');
});

test('parution datée : chaque vidéo à sa date, à 12 h GMT (ancien calendrier des visites de leçon)', () => avecCalendrier(() => {
  const lec = (quand) => codes(mt.visibles(d(quand), MEDIAS)).filter((c) => c.startsWith('PUB-LEC'));
  assert.deepEqual(lec('2027-01-01T15:00:00Z'), []);
  assert.deepEqual(lec('2027-01-07T11:59:59Z'), []);
  assert.deepEqual(lec('2027-01-07T12:00:00Z'), ['PUB-LEC-01']);
  assert.deepEqual(lec('2027-01-21T11:59:00Z'), ['PUB-LEC-01', 'PUB-LEC-03', 'PUB-LEC-07']);
  assert.deepEqual(lec('2027-01-21T12:00:00Z'), ['PUB-LEC-01', 'PUB-LEC-03', 'PUB-LEC-04', 'PUB-LEC-07']);
  assert.equal(lec('2027-01-30T12:00:00Z').length, 8);
}));

// Vidéos non conformes supprimées de la médiathèque (fiche, vignette et fichier) le 1er janvier 2027
// Les cinq vidéos à refaire sont revenues dans leur nouvelle version (TUT-TP-05, 06, 07, TUT-PLT-01, 03) ;
// PUB-DIS-02 et PUB-DIS-04 sont revenues le 2 janvier 2027, par exception de l'utilisateur
const SUPPRIMEES = ['TUT-PLT-04', 'PUB-PLT-01', 'PUB-PLT-02', 'ANN-01', 'PUB-DIS-01', 'PUB-DIS-03'];

test('pas de lecteur vide ; carte réservée ou masquée : jamais d’adresse de fichier', () => {
  const l = mt.visibles(d('2027-02-01T00:00:00Z'), MEDIAS);
  assert.ok(!codes(l).includes('CAP-07') && !codes(l).includes('CAP-08'), 'sans fichier : absente');
  assert.deepEqual(codes(mt.visibles(d('2027-02-01T00:00:00Z'), {})), [], 'stockage vide : aucune vidéo');
  // Mécanismes gardés pour l'avenir, vérifiés sur des fiches d'essai
  data.VIDEOS.push({ code: 'TUT-PLT-98', titre: 'Essai réservé', texte: '', cycle: '', discipline: 'EduWeb', cours: '', prix: 0, acces: 'R', duree: '' },
    { code: 'TUT-PLT-99', titre: 'Essai masqué', texte: '', cycle: '', discipline: 'EduWeb', cours: '', prix: 0, acces: 'P', duree: '', masque: 'essai' });
  try {
    const avec = { ...MEDIAS, 'TUT-PLT-98': { H: 'https://blob.test/reserve.mp4' }, 'TUT-PLT-99': { H: 'https://blob.test/masque.mp4' } };
    const e = mt.visibles(d('2027-02-01T00:00:00Z'), avec);
    const reservee = e.find((v) => v.code === 'TUT-PLT-98');
    assert.deepEqual([reservee.h, reservee.v], ['', ''], 'carte fermée, sans adresse de fichier');
    assert.ok(!codes(e).includes('TUT-PLT-99'), 'fiche masquée : absente, même avec un fichier');
  } finally { data.VIDEOS.splice(-2, 2); }
});

test('vidéos non conformes supprimées : ni fiche, ni vignette', () => {
  const fs = require('fs');
  for (const c of SUPPRIMEES) {
    assert.ok(!data.VIDEOS.some((v) => v.code === c), c + ' : fiche supprimée');
    assert.ok(!fs.existsSync(path.join(__dirname, '..', 'public', 'images', 'mediatheque', c + '.webp')), c + ' : vignette supprimée');
  }
  assert.equal(data.VIDEOS.length, 31, '22 vidéos conformes, les 5 refaites, la vidéo des jeux, PUB-LEC-09, PUB-DIS-02 et PUB-DIS-04 (2 janvier 2027)');
  data.VIDEOS.forEach((v) => assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', 'images', 'mediatheque', v.code + '.webp')), v.code + ' : vignette présente'));
});

test('liste du stockage : code et sens reconnus, le fichier le plus récent l’emporte', () => {
  const m = mt.lireListe([
    { pathname: 'eduweb/mediatheque/CAP-01_H-aaa.mp4', url: 'u1', uploadedAt: '2027-01-01T10:00:00Z' },
    { pathname: 'eduweb/mediatheque/CAP-01_H-bbb.mp4', url: 'u2', uploadedAt: '2027-01-02T10:00:00Z' },
    { pathname: 'eduweb/mediatheque/TUT-TP-01_V-ccc.mp4', url: 'u3', uploadedAt: '2027-01-01T10:00:00Z' },
    { pathname: 'eduweb/mediatheque/PUB-LEC-04_H-ddd.mp4', url: 'u4', uploadedAt: '2027-01-01T10:00:00Z' },
    { pathname: 'eduweb/ressources/autre.mp4', url: 'x', uploadedAt: '2027-01-01T10:00:00Z' },
  ]);
  assert.deepEqual(m, { 'CAP-01': { H: 'u2' }, 'TUT-TP-01': { V: 'u3' }, 'PUB-LEC-04': { H: 'u4' } });
});

test('vidéo à la une : la leçon de PC 3e dès sa parution, sinon le TP de distillation', () => avecCalendrier(() => {
  assert.equal(mt.aLaUne(mt.visibles(d('2027-01-01T15:00:00Z'), MEDIAS)).video.code, 'TUT-TP-02');
  const une = mt.aLaUne(mt.visibles(d('2027-01-21T12:00:00Z'), MEDIAS));
  assert.equal(une.video.code, 'PUB-LEC-04');
  assert.equal(une.image, '/images/mediatheque/une.webp?v=1');
}));

function rendre(quand, demande = {}) {
  const liste = mt.visibles(d(quand), MEDIAS).map((v) => ({ ...v, vues: v.code === 'CAP-01' ? 1234 : v.code === 'CAP-02' ? 1 : 0 }));
  const choix = mt.cible(liste, demande, d(quand));
  const lecteur = liste.map((v) => ({ c: v.code, t: v.titre, p: v.texte, y: v.cycle, d: v.discipline, co: v.cours, px: v.prix, a: v.acces, h: v.h, v: v.v, m: v.duree, cta: v.cta || '', u: v.adresse, i: v.vignette }));
  return ejs.renderFile(path.join(__dirname, '..', 'views', 'mediatheque.ejs'), {
    rubriques: mt.rubriques(liste), une: mt.aLaUne(liste), disciplines: mt.disciplines(liste), nombre: liste.length,
    rubActive: choix.rubrique ? choix.rubrique.prefixe : '', videoActive: choix.video ? choix.video.code : '', titrePage: 'Médiathèque',
    lecteur: JSON.stringify(lecteur).replace(/</g, '\\u003c'), tarifs: data.TARIFS, eschool: data.ESCHOOL, fcfa: mt.fcfa, libelleVues: mt.libelleVues, v: () => 'test',
  });
}
const titresRubriques = (h) => [...h.matchAll(/<h2 class="mt-rub"><a href="[^"]+" data-rub-lien="[^"]+">([^<]+)<\/a><\/h2>/g)].map((m) => m[1]);

test('page : inscription toujours proposée, abonnement annuel, mention de protection, pas de téléchargement', async () => {
  const h = await rendre('2027-01-01T15:00:00Z');
  assert.match(h, /class="mt-bas"><a class="btn btn--primary" target="_blank" rel="noopener" href="https:\/\/e-school\.eduweb\.ci\/login\/signup\.php">Crée ton compte et abonne-toi<\/a>/);
  assert.ok((h.match(/abonnement annuel/g) || []).length >= 10, '« abonnement annuel » précisé');
  assert.doesNotMatch(h, /pour 12 mois</, 'jamais le seul « pour 12 mois » sous un prix');
  assert.match(h, /© EduWeb – reproduction interdite/);
  assert.doesNotMatch(h, /\sdownload[\s=>]/, 'aucun bouton de téléchargement');
  assert.match(h, /controlslist="nodownload noremoteplayback"/);
  assert.doesNotMatch(h, /drive\.google|elevenlabs|intelligence artificielle|\bIA\b|file:\/\//i);
  // Jamais de lien vers un TP ni vers une activité d'E-School : l'inscription, la connexion et, depuis le 2 janvier 2027
  // (boutons « Abonne-toi » vers le cours de la vidéo, accord de l'utilisateur), la page d'inscription au cours
  const eschool = [...new Set((h.match(/https:\/\/e-school\.eduweb\.ci[^"'\s<]*/g) || []))].sort();
  const autorisees = /^https:\/\/e-school\.eduweb\.ci\/(login\/index\.php|login\/signup\.php|enrol\/index\.php\?id=\d+)$/;
  assert.deepEqual(eschool.filter((u) => !autorisees.test(u)), [], 'aucun lien vers un TP, une activité ou une autre page');
  const numeros = new Set(data.VIDEOS.flatMap((v) => (typeof v.eschool === 'number' ? [v.eschool] : (v.eschool || []).map((x) => x[1]))));
  for (const u of eschool.filter((x) => x.includes('enrol/'))) assert.ok(numeros.has(Number(u.split('=')[1])), u + ' : cours d’aucune vidéo');
  assert.ok(eschool.includes('https://e-school.eduweb.ci/login/index.php') && eschool.includes('https://e-school.eduweb.ci/login/signup.php'));
  assert.doesNotMatch(h, /\/mod\/|course\/view\.php|scorm/i);
  assert.match(h, /🔒 Le TP à faire est réservé aux abonnés/);
  assert.match(h, /<b>5\u00a0000\u00a0FCFA<\/b> · abonnement annuel/);
});

test('page : rien d’un parcours de leçon avant sa date, pas même son adresse de fichier', () => avecCalendrier(async () => {
  const avant = await rendre('2027-01-06T12:00:00Z');
  assert.doesNotMatch(avant, /PUB-LEC|La phrase|Visite une leçon complète/);
  const apres = await rendre('2027-01-07T12:00:00Z');
  assert.match(apres, /PUB-LEC-01_H-x\.mp4/);
  assert.deepEqual(titresRubriques(apres).slice(0, 2), ['Actualités', 'Visite une leçon complète']);
  assert.doesNotMatch(apres, /PUB-LEC-0[2-8]/);
}));

test('compteur de visionnage : affiché sur chaque vidéo publique, pas sur la carte fermée', async () => {
  const h = await rendre('2027-01-01T15:00:00Z');
  assert.match(h, /data-vues="CAP-01" data-n="1234"><span aria-hidden="true">👁<\/span> 1\u00a0234\u00a0vues</);
  assert.match(h, /data-vues="CAP-02" data-n="1"><span aria-hidden="true">👁<\/span> 1\u00a0vue</);
  assert.match(h, /data-vues="CAP-03" data-n="0"><span aria-hidden="true">👁<\/span> 0\u00a0vue</);
  assert.doesNotMatch(h, /data-vues="TUT-PLT-04"/);
});

test('compteur de visionnage : une vue par vidéo publique et parue, pas deux fois de suite par navigateur', async () => {
  const lignes = {};
  let panne = false;
  const prisma = { siteStat: {
    upsert: async ({ where, create, update }) => { if (panne) throw new Error('P1001'); lignes[where.id] = lignes[where.id] ? lignes[where.id] + update.visits.increment : create.visits; },
    findMany: async ({ where }) => { if (panne) throw new Error('P1001'); return Object.entries(lignes).filter(([id]) => id.startsWith(where.id.startsWith)).map(([id, visits]) => ({ id, visits })); },
  } };
  const quand = d('2027-01-10T09:00:00Z');
  const apres = (min) => new Date(quand.getTime() + min * 60 * 1000);
  const vue = (code, ip, navigateur, maintenant = quand) => mt.compterVue(prisma, { code, ip, navigateur, maintenant });
  assert.equal(await vue('CAP-01', '1.1.1.1', 'nav0000aaaa'), true);
  assert.equal(await vue('CAP-01', '1.1.1.1', 'nav0000aaaa'), false, 'même navigateur, aussitôt après');
  assert.equal(await vue('CAP-01', '1.1.1.1', 'nav0000aaaa', apres(1.9)), false, 'même navigateur, moins de 2 min');
  assert.equal(await vue('CAP-01', '1.1.1.1', 'nav0000aaaa', apres(2.1)), true, 'même navigateur, plus de 2 min après');
  // Même adresse internet (classe, cybercafé, opérateur mobile) : chaque navigateur compte
  assert.equal(await vue('CAP-01', '1.1.1.1', 'nav0000bbbb'), true, 'autre navigateur, même adresse');
  assert.equal(await vue('CAP-01', '2.2.2.2', 'nav0000aaaa'), true, 'autre adresse');
  // Sans identifiant (ou identifiant invalide) : l'adresse seule sert de filtre
  assert.equal(await vue('CAP-02', '3.3.3.3'), true);
  assert.equal(await vue('CAP-02', '3.3.3.3', 'x'), false, 'identifiant trop court : ignoré');
  assert.equal(await vue('CAP-02', '3.3.3.3', 'a-b c<d>e"f'), false, 'identifiant invalide : ignoré');
  assert.deepEqual(lignes, { 'video:CAP-01': 4, 'video:CAP-02': 1 });
  // Garde-fou : 30 vues d'une vidéo par adresse et par 10 minutes au plus
  for (let i = 0; i < 30; i++) assert.equal(await vue('CAP-04', '4.4.4.4', 'classe' + String(i).padStart(4, '0')), true, 'élève ' + i);
  assert.equal(await vue('CAP-04', '4.4.4.4', 'classe0030'), false, '31e vue en 10 min');
  assert.equal(await vue('CAP-05', '4.4.4.4', 'classe0030'), true, 'autre vidéo : comptée');
  assert.equal(await vue('CAP-04', '4.4.4.4', 'classe0030', apres(10.1)), true, 'dix minutes plus tard');
  assert.equal(lignes['video:CAP-04'], 31);
  // Catalogue seul : vidéo supprimée, pas encore parue, inconnue, réservée ou masquée : jamais comptée
  assert.equal(await vue('PUB-DIS-01', '5.5.5.5', 'nav0000aaaa'), false, 'vidéo supprimée');
  assert.equal(await avecCalendrier(() => vue('PUB-LEC-04', '5.5.5.5', 'nav0000aaaa')), false, 'vidéo pas encore parue');
  assert.equal(await vue('site', '5.5.5.5', 'nav0000aaaa'), false, 'code inconnu (la ligne « site » de SiteStat n’est jamais touchée)');
  data.VIDEOS.push({ code: 'CAP-96', titre: 'Essai réservé', texte: '', cycle: '2', discipline: 'SVT', cours: '', prix: 0, acces: 'R', duree: '1:00' },
    { code: 'CAP-97', titre: 'Essai masqué', texte: '', cycle: '2', discipline: 'SVT', cours: '', prix: 0, acces: 'P', masque: true, duree: '1:00' });
  try {
    assert.equal(await vue('CAP-96', '5.5.5.5', 'nav0000aaaa'), false, 'vidéo réservée');
    assert.equal(await vue('CAP-97', '5.5.5.5', 'nav0000aaaa'), false, 'vidéo masquée');
  } finally {
    data.VIDEOS.splice(data.VIDEOS.findIndex((v) => v.code === 'CAP-96'), 2);
  }
  // Vidéo du catalogue : comptée même si la liste du stockage de cette instance est vide ou ancienne
  // (instance qui démarre : vues perdues, réponse 202, jusqu'au 2 janvier 2027)
  assert.equal(await vue('CAP-07', '5.5.5.5', 'nav0000aaaa'), true);
  assert.equal(Object.keys(lignes).filter((k) => !/^video:CAP-0[124579]$/.test(k)).length, 0, 'aucune autre ligne');
  // Base en panne : rien d'écrit, la vue peut être renvoyée tout de suite
  panne = true;
  await assert.rejects(vue('CAP-09', '6.6.6.6', 'nav0000aaaa'), /P1001/);
  panne = false;
  assert.equal(await vue('CAP-09', '6.6.6.6', 'nav0000aaaa'), true, 'renvoi accepté après la panne');
  assert.equal(lignes['video:CAP-09'], 1);
  // Compteurs : si la base ne répond pas, les derniers nombres lus plutôt que « 0 vue »
  const lus = await mt.vues(prisma);
  assert.equal(lus['CAP-01'], 4);
  panne = true;
  assert.deepEqual(await mt.vues(prisma), lus, 'base en panne : derniers compteurs lus');
  panne = false;
});

// Mini-environnement du lecteur pour les écouteurs du compteur (public/js/mediatheque.js)
// Appareils : téléphone Android (défaut), iPad (Mac tactile, grand écran), Mac de bureau, iPhone en « site pour
// ordinateur » (Mac tactile, petit écran)
const APPAREILS = {
  android: { ua: 'Mozilla/5.0 (Linux; Android 13) Mobile', touch: 5, ecran: { width: 412, height: 915 } },
  ipad: { ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15', touch: 5, ecran: { width: 820, height: 1180 } },
  mac: { ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15', touch: 0, ecran: { width: 1440, height: 900 } },
  iphoneOrdi: { ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15', touch: 5, ecran: { width: 390, height: 844 } },
  tabAndroid: { ua: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', touch: 5, ecran: { width: 800, height: 1280 } },
  linux: { ua: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', touch: 0, ecran: { width: 1920, height: 1080 } },
};
function lecteurSimule({ statut = 204, rejet = false, sansFetch = false, beacon = true, differe = false, sansStockage = false, stock = {}, stockPartage = null, referrer = '', video = '', appareil = 'android' } = {}) {
  const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'mediatheque.js'), 'utf8').replace(/\r\n/g, '\n');
  const src = js.slice(js.indexOf('  var compteePourCetteOuverture = false'), js.indexOf('  // Pas de menu « Enregistrer la vidéo sous… »'));
  const env = { appels: [], options: [], beacons: [], stock: stockPartage || { ...stock }, spans: {}, ecoutes: {}, enAttente: [] };
  const on = (cible) => (t, fn) => { (env.ecoutes[cible + ':' + t] = env.ecoutes[cible + ':' + t] || []).push(fn); };
  const vid = { currentTime: 0, duration: 60, paused: true, seeking: false, currentSrc: '', addEventListener: on('vid') };
  const panne = () => { throw new Error('stockage indisponible'); };
  const localStorage = sansStockage ? { getItem: panne, setItem: panne, removeItem: panne }
    : { getItem: (k) => env.stock[k] ?? null, setItem: (k, v) => { env.stock[k] = String(v); }, removeItem: (k) => { delete env.stock[k]; } };
  const fetch = sansFetch ? undefined : (url, o) => {
    env.appels.push([url, o.method, String(o.body)]);
    env.options.push({ keepalive: o.keepalive, credentials: o.credentials });
    if (rejet) return Promise.reject(new Error('réseau'));
    if (url.endsWith('/duree')) return Promise.resolve({ status: 204 });
    const reponse = { status: statut };
    if (differe) return new Promise((ok) => { env.enAttente.push(() => ok(reponse)); });
    return Promise.resolve(reponse);
  };
  const navigator = {
    sendBeacon: (url, corps) => { env.beacons.push([url, String(corps)]); return beacon; },
    userAgent: APPAREILS[appareil].ua,
    maxTouchPoints: APPAREILS[appareil].touch,
  };
  const document = {
    referrer, visibilityState: 'visible', addEventListener: on('document'),
    querySelectorAll: (sel) => { const c = /data-vues="([^"]+)"/.exec(sel)[1]; env.spans[c] = env.spans[c] || [{ lastChild: { textContent: ' 0 vue' } }]; return env.spans[c]; },
  };
  env.document = document;
  const f = new Function('vid', 'localStorage', 'fetch', 'navigator', 'document', 'window', 'location', 'CFG', 'URL', 'URLSearchParams',
    'var cur = null;\n' + src + '\nreturn function (x) { cur = x; nouvelleOuverture(x); };');
  const ouvrir = f(vid, localStorage, fetch, navigator, document, { fetch, addEventListener: on('window'), screen: APPAREILS[appareil].ecran, crypto: require('crypto').webcrypto },
    { origin: 'https://family.eduweb.ci' }, { video }, URL, URLSearchParams);
  env.ouvrir = (x) => { vid.paused = true; ouvrir(x); }; // nouvelle source : lecteur à l'arrêt jusqu'à « play »
  env.vid = vid;
  const emettre = (t, cible = 'vid') => (env.ecoutes[cible + ':' + t] || []).forEach((fn) => fn());
  env.emettre = emettre;
  const attendre = () => new Promise((ok) => setImmediate(ok));
  // Lecture de a à b secondes, par pas de 0,25 s (comme timeupdate) ; « play » seulement au départ d'une pause
  env.lire = async (a, b) => {
    if (vid.paused) { vid.paused = false; emettre('play'); }
    for (let t = a; t <= b + 1e-9; t += 0.25) { vid.currentTime = t; emettre('timeupdate'); }
    await attendre(); await attendre();
  };
  env.pause = () => { vid.paused = true; emettre('pause'); };
  // Barre de lecture déplacée (vidéo en pause ou en lecture) : seeking, puis timeupdate à la nouvelle position
  env.deplacer = async (t) => { vid.seeking = true; emettre('seeking'); vid.currentTime = t; emettre('timeupdate'); vid.seeking = false; emettre('timeupdate'); await attendre(); };
  env.repondre = async () => { env.enAttente.splice(0).forEach((ok) => ok()); await attendre(); await attendre(); };
  env.affiche = (c) => (env.spans[c] ? env.spans[c][0].lastChild.textContent.replace(/\u00a0/g, ' ') : null);
  env.vues = () => env.appels.filter((a) => a[0] === '/mediatheque/vue').map((a) => a[2].replace(/&n=[a-z0-9]*/, '').replace(/&v=v[a-z0-9]{24}/, ''));
  // Identifiant choisi par la page pour la k-ième vue envoyée
  env.idVue = (k = 0) => new URLSearchParams(env.appels.filter((a) => a[0] === '/mediatheque/vue')[k][2]).get('v');
  env.duree = (k, s, p) => 'id=' + env.idVue(k) + '&s=' + s + '&p=' + p;
  env.durees = () => env.beacons.filter((b) => b[0] === '/mediatheque/vue/duree').map((b) => b[1]);
  return env;
}

test('compteur côté page : 3 s de lecture réelle, nombre augmenté si le serveur a compté la vue (204), 6 h par navigateur', async () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'mediatheque.js'), 'utf8');
  assert.match(js, /function ouvrir\(x\) \{\s+cur = x;\s+nouvelleOuverture\(x\);/, 'chaque ouverture remet le compteur à zéro et ouvre une séance');
  // Lecture réelle de 3 s, vue comptée : une requête (keepalive, sans sendBeacon), nombre affiché + 1
  let e = lecteurSimule();
  const cap = { c: 'CAP-01', a: 'P', n: 4 };
  e.ouvrir(cap);
  await e.lire(0, 2.75);
  assert.equal(e.vues().length, 0, 'moins de 3 s : rien');
  await e.lire(3, 3.25);
  assert.deepEqual(e.vues(), ['code=CAP-01&f=H&s=site']);
  assert.deepEqual(e.options[0], { keepalive: true, credentials: 'same-origin' });
  assert.equal(e.beacons.length, 0, 'pas de sendBeacon en plus');
  assert.equal(e.affiche('CAP-01'), ' 5 vues');
  assert.equal(cap.n, 5);
  assert.ok(Number(e.stock['mtVue:CAP-01']) > Date.now() - 1000);
  // Identifiant aléatoire du navigateur, gardé d'une ouverture à l'autre
  const id = e.stock.mtNav;
  assert.match(id, /^[a-z0-9]{8,32}$/);
  assert.match(e.idVue(0), /^v[a-z0-9]{24}$/, 'identifiant de la vue choisi par la page');
  assert.equal(e.appels[0][2], 'code=CAP-01&n=' + id + '&f=H&s=site&v=' + e.idVue(0));
  await e.lire(3.5, 10);
  assert.equal(e.vues().length, 1, 'une seule vue par ouverture');
  e.ouvrir(cap); await e.lire(0, 4);
  assert.equal(e.vues().length, 1, 'même navigateur, moins de 6 h : pas de nouvelle vue');
  assert.equal(lecteurSimule({ stock: { mtNav: id } }).stock.mtNav, id, 'identifiant réutilisé');
  // Limite des 6 h
  e = lecteurSimule({ stock: { 'mtVue:CAP-02': String(Date.now() - 6 * 3600 * 1000 + 60000) } });
  e.ouvrir({ c: 'CAP-02', a: 'P', n: 0 }); await e.lire(0, 4);
  assert.equal(e.vues().length, 0, '5 h 59 après : pas de nouvelle vue');
  e = lecteurSimule({ stock: { 'mtVue:CAP-02': String(Date.now() - 6 * 3600 * 1000 - 1000) } });
  e.ouvrir({ c: 'CAP-02', a: 'P', n: 0 }); await e.lire(0, 4);
  assert.equal(e.vues().length, 1, '6 h après : nouvelle vue');
  // Avancer la barre ne compte pas : en pause, ou d'un bond pendant la lecture
  e = lecteurSimule();
  e.ouvrir({ c: 'CAP-04', a: 'P', n: 0 });
  await e.deplacer(30);
  assert.equal(e.vues().length, 0, 'barre avancée en pause : rien');
  await e.lire(30, 31); await e.deplacer(50); await e.lire(50, 51.5);
  assert.equal(e.vues().length, 0, 'bonds pendant la lecture (2,5 s jouées en tout) : rien');
  await e.lire(51.75, 52);
  assert.equal(e.vues().length, 1, '3 s jouées : comptée');
  e = lecteurSimule();
  e.ouvrir({ c: 'CAP-05', a: 'P', n: 0 });
  e.vid.paused = false;
  for (const t of [1, 5, 9]) { e.vid.currentTime = t; (e.ecoutes['vid:timeupdate'] || []).forEach((fn) => fn()); }
  assert.equal(e.vues().length, 0, 'sauts de 4 s sans événement seeking : pas comptés');
  // Barre tirée pas à pas (seeking reste vrai) ou positions qui changent vidéo en pause : rien
  const tic = (t) => { e.vid.currentTime = t; (e.ecoutes['vid:timeupdate'] || []).forEach((fn) => fn()); };
  e.vid.seeking = true; (e.ecoutes['vid:seeking'] || []).forEach((fn) => fn());
  for (let t = 10; t <= 16; t += 0.5) tic(t);
  e.vid.seeking = false;
  assert.equal(e.vues().length, 0, 'barre tirée : pas comptée');
  e.vid.paused = true;
  for (let t = 20; t <= 26; t += 0.25) tic(t);
  assert.equal(e.vues().length, 0, 'en pause : pas comptée');
  // Repère de 6 h posé à l'envoi : page quittée avant la réponse, vue comptée par le serveur, pas de seconde vue
  e = lecteurSimule({ differe: true });
  const v6 = { c: 'CAP-06', a: 'P', n: 1 };
  e.ouvrir(v6); await e.lire(0, 3.5);
  assert.equal(e.vues().length, 1);
  assert.ok(e.stock['mtVue:CAP-06'], 'repère posé dès l’envoi');
  assert.equal(e.affiche('CAP-06'), null, 'nombre inchangé tant que le serveur n’a pas répondu');
  e.ouvrir(v6); await e.lire(0, 4);
  assert.equal(e.vues().length, 1, 'réouverture avant la réponse : pas de seconde vue');
  // Réponse arrivée après un changement de vidéo : c'est la bonne vidéo qui augmente
  e = lecteurSimule({ differe: true });
  const a = { c: 'CAP-07', a: 'P', n: 3 }, b = { c: 'CAP-09', a: 'P', n: 8 };
  e.ouvrir(a); await e.lire(0, 3.5);
  e.ouvrir(b); await e.lire(0, 1);
  await e.repondre();
  assert.equal(e.affiche('CAP-07'), ' 4 vues');
  assert.equal(a.n, 4); assert.equal(b.n, 8);
  assert.equal(e.affiche('CAP-09'), null);
  // Vue refusée par le serveur (202) : repère retiré, nombre inchangé, renvoyée à la prochaine ouverture seulement
  e = lecteurSimule({ statut: 202 });
  const v2 = { c: 'CAP-02', a: 'P', n: 2 };
  e.ouvrir(v2); await e.lire(0, 10);
  assert.equal(e.vues().length, 1, 'une seule requête pendant cette ouverture');
  assert.equal(e.affiche('CAP-02'), null, 'affichage inchangé');
  assert.equal(v2.n, 2);
  assert.equal(e.stock['mtVue:CAP-02'], undefined, 'repère retiré');
  e.ouvrir(v2); await e.lire(0, 3.5);
  assert.equal(e.vues().length, 2, 'renvoyée à la prochaine ouverture');
  // 201 (réponse d'un serveur plus ancien) : pas comptée ici, repère retiré
  e = lecteurSimule({ statut: 201 });
  e.ouvrir({ c: 'CAP-09', a: 'P', n: 0 }); await e.lire(0, 3.5);
  assert.equal(e.affiche('CAP-09'), null);
  assert.equal(e.stock['mtVue:CAP-09'], undefined);
  // Réseau coupé : nombre inchangé, repère retiré
  e = lecteurSimule({ rejet: true });
  e.ouvrir({ c: 'CAP-04', a: 'P', n: 0 }); await e.lire(0, 3.5);
  assert.equal(e.affiche('CAP-04'), null);
  assert.equal(e.stock['mtVue:CAP-04'], undefined);
  // Vidéo courte (2 s) : comptée à 1,5 s ; vidéo réservée : jamais
  e = lecteurSimule();
  e.vid.duration = 2; e.ouvrir({ c: 'CAP-05', a: 'P', n: 0 }); await e.lire(0, 1.25);
  assert.equal(e.vues().length, 0);
  await e.lire(1.5, 1.5);
  assert.equal(e.vues().length, 1);
  e.vid.duration = 60; e.ouvrir({ c: 'X-01', a: 'R', n: 0 }); await e.lire(0, 30);
  assert.equal(e.vues().length, 1, 'vidéo réservée : jamais comptée');
  // Navigateur sans fetch : sendBeacon (pas de réponse à lire) ; envoi refusé : nombre inchangé, repère retiré
  e = lecteurSimule({ sansFetch: true });
  e.ouvrir({ c: 'CAP-06', a: 'P', n: 1 }); await e.lire(0, 3.5);
  assert.deepEqual(e.beacons.map((x) => [x[0], x[1].replace(/&n=[a-z0-9]*/, '').replace(/&v=v[a-z0-9]{24}/, '')]), [['/mediatheque/vue', 'code=CAP-06&f=H&s=site']]);
  assert.equal(e.affiche('CAP-06'), ' 2 vues');
  e = lecteurSimule({ sansFetch: true, beacon: false });
  e.ouvrir({ c: 'CAP-06', a: 'P', n: 1 }); await e.lire(0, 3.5);
  assert.equal(e.affiche('CAP-06'), null, 'envoi refusé : nombre inchangé');
  assert.equal(e.stock['mtVue:CAP-06'], undefined);
  // Navigation privée (stockage indisponible) : la vue part quand même, sans identifiant du navigateur ;
  // repère gardé pour cette page (pas de seconde vue à la réouverture)
  e = lecteurSimule({ sansStockage: true });
  e.ouvrir({ c: 'CAP-01', a: 'P', n: 0 }); await e.lire(0, 3.5);
  assert.deepEqual(e.appels.map((x) => x[2].replace(/&v=v[a-z0-9]{24}$/, '')), ['code=CAP-01&n=&f=H&s=site']);
  assert.equal(e.affiche('CAP-01'), ' 1 vue');
  e.ouvrir({ c: 'CAP-01', a: 'P', n: 1 }); await e.lire(0, 5);
  assert.equal(e.vues().length, 1, 'même page : pas de seconde vue');
});


test('statistiques côté page : temps regardé, part vue, format, arrivée, même vue rouverte dans les 6 h', async () => {
  // Durée envoyée toutes les 30 s de lecture puis à la pause, sous l'identifiant choisi par la page ; avance rapide exclue
  let e = lecteurSimule();
  const x = { c: 'PUB-LEC-09', a: 'P', n: 0, h: 'h.mp4', v: 'v.mp4' };
  e.ouvrir(x);
  e.vid.currentSrc = 'v.mp4';
  await e.lire(0, 20);
  assert.deepEqual(e.vues(), ['code=PUB-LEC-09&f=V&s=site'], 'format vertical');
  const V = e.idVue(0);
  assert.deepEqual(JSON.parse(e.stock['mtSeance:PUB-LEC-09']).id, V, 'repère de la séance posé dès l’envoi de la vue');
  await e.deplacer(120); // comme un navigateur : seeking puis timeupdate, sans « play »
  await e.lire(120, 135);
  assert.deepEqual(e.durees(), [e.duree(0, 30, 30)], '30 s regardées (les 100 s sautées ne comptent pas)');
  await e.lire(135.25, 140);
  e.pause();
  assert.deepEqual(e.durees().slice(1), [e.duree(0, 40, 40)]);
  e.pause();
  assert.equal(e.durees().length, 2, 'rien de nouveau : pas de nouvel envoi');
  // Petit saut en avant (1,5 s, avec « seeking ») ou bond sans « seeking » : rien de compté
  const e2 = lecteurSimule();
  e2.ouvrir({ c: 'CAP-06', a: 'P', n: 0 });
  await e2.lire(0, 10); await e2.deplacer(11.5); await e2.lire(11.75, 12);
  e2.vid.currentTime = 20; e2.emettre('timeupdate'); await e2.lire(20.25, 21);
  e2.pause();
  assert.deepEqual(e2.durees(), [e2.duree(0, 12, 12)], '10 + 0,5 + 1 s jouées (11,5 s) ; ni le saut de 1,5 s ni le bond de 8 s');
  // Passage revu : le temps regardé monte, la part vue non
  await e.deplacer(0); await e.lire(0, 10); e.pause();
  assert.deepEqual(e.durees().slice(2), [e.duree(0, 50, 40)]);
  // Même vue rouverte (moins de 6 h) : pas de nouvelle vue, la même ligne continue de croître
  e.ouvrir(x);
  await e.lire(20, 30); e.pause();
  assert.equal(e.vues().length, 1, 'pas de nouvelle vue');
  assert.deepEqual(e.durees().slice(3), [e.duree(0, 60, 50)]);
  // … même après un rechargement de la page (repères gardés par le navigateur)
  const stock = { ...e.stock };
  e = lecteurSimule({ stock });
  e.ouvrir(x); await e.lire(50, 58); e.pause();
  assert.deepEqual([e.vues().length, e.durees()], [0, ['id=' + V + '&s=68&p=58']]);
  // Vue de plus de 6 h : nouvelle vue, nouvel identifiant (l'ancienne ligne n'est plus touchée)
  const vieux = Date.now() - 7 * 3600 * 1000;
  e = lecteurSimule({ stock: { 'mtVue:CAP-03': String(vieux), 'mtSeance:CAP-03': JSON.stringify({ id: 'vancienne0000000000000001', m: vieux, s: 100, c: '111' }) } });
  e.ouvrir({ c: 'CAP-03', a: 'P', n: 0 }); await e.lire(0, 4); e.pause();
  assert.equal(e.vues().length, 1);
  assert.notEqual(e.idVue(0), 'vancienne0000000000000001');
  assert.deepEqual(e.durees(), [e.duree(0, 4, 4)]);
  // Limite des 6 h atteinte entre l'ouverture et les 3 s de lecture : la séance reprise repart à zéro sur la
  // nouvelle vue (ni le temps ni la part vue de l'ancienne ne lui sont ajoutés)
  const st = {}, avant = Date.now() - 3600 * 1000;
  e = lecteurSimule({ stockPartage: st });
  Object.assign(st, { 'mtVue:CAP-03': String(avant), 'mtSeance:CAP-03': JSON.stringify({ id: 'vancienne0000000000000002', m: avant, s: 50, c: '1'.repeat(50) }) });
  e.ouvrir({ c: 'CAP-03', a: 'P', n: 0 }); // vue de moins de 6 h : séance reprise…
  st['mtVue:CAP-03'] = String(Date.now() - 7 * 3600 * 1000); // … mais les 6 h sont passées avant les 3 s de lecture
  await e.lire(0, 4); e.pause();
  assert.equal(e.vues().length, 1, 'nouvelle vue');
  assert.deepEqual(e.durees(), [e.duree(0, 4, 4)], '4 s, pas 54 s ni une vue complète');
  // Repère abîmé ou d'une autre vue : ignoré
  e = lecteurSimule({ stock: { 'mtVue:CAP-05': String(Date.now()), 'mtSeance:CAP-05': '{pas du json' } });
  e.ouvrir({ c: 'CAP-05', a: 'P', n: 0 }); await e.lire(0, 4); e.pause();
  assert.deepEqual(e.durees(), []);
  const maintenant = Date.now();
  e = lecteurSimule({ stock: { 'mtVue:CAP-05': String(maintenant), 'mtSeance:CAP-05': JSON.stringify({ id: 'vautrevue0000000000000001', m: maintenant - 1000, s: 9, c: '1' }) } });
  e.ouvrir({ c: 'CAP-05', a: 'P', n: 0 }); await e.lire(0, 4); e.pause();
  assert.deepEqual(e.durees(), [], 'repère d’une autre vue');
  // Changement de vidéo pendant la lecture (sans « pause ») : le temps pas encore envoyé part
  e = lecteurSimule();
  e.ouvrir({ c: 'CAP-01', a: 'P', n: 0 }); await e.lire(0, 12);
  e.ouvrir({ c: 'CAP-02', a: 'P', n: 0 });
  assert.deepEqual(e.durees(), [e.duree(0, 12, 12)]);
  // Page passée en arrière-plan (téléphone) : envoi
  await e.lire(0, 8);
  e.document.visibilityState = 'hidden'; e.emettre('visibilitychange', 'document');
  assert.deepEqual(e.durees().slice(1), [e.duree(1, 8, 8)]);
  // Page quittée : dernier envoi
  e.document.visibilityState = 'visible';
  await e.lire(8.25, 10); e.emettre('pagehide', 'window');
  assert.deepEqual(e.durees().slice(2), [e.duree(1, 10, 10)]);
  // Lecteur fermé : le temps part avant que la source soit retirée (load() annule l'événement « pause »)
  const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'mediatheque.js'), 'utf8');
  assert.match(js, /dlg\.addEventListener\('close', function \(\) \{ if \(dlg\.open\) return; apresFermeture\(\); finSeance\(\); vid\.pause\(\); vid\.removeAttribute\('src'\); vid\.load\(\); \}\);/);
  assert.match(js, /finSeance\(\); vid\.pause\(\); vid\.removeAttribute\('src'\); vid\.load\(\); \/\/ navigateur sans <dialog>/);
  // Vue refusée par le serveur (202) : aucune durée envoyée, repères retirés
  e = lecteurSimule({ statut: 202 });
  e.ouvrir({ c: 'CAP-02', a: 'P', n: 0 }); await e.lire(0, 4); await e.lire(4.25, 40); e.pause();
  assert.deepEqual(e.durees(), []);
  assert.deepEqual([e.stock['mtVue:CAP-02'], e.stock['mtSeance:CAP-02']], [undefined, undefined]);
  // iPad (se présente comme un Mac, tactile, grand écran) : indice « tablette » ; Mac de bureau et iPhone en
  // « site pour ordinateur » : non
  for (const [appareil, attendu] of [['ipad', 'code=CAP-02&f=H&s=site&a=tablette'], ['mac', 'code=CAP-02&f=H&s=site'], ['iphoneOrdi', 'code=CAP-02&f=H&s=site'],
    ['tabAndroid', 'code=CAP-02&f=H&s=site&a=tablette'], ['linux', 'code=CAP-02&f=H&s=site']]) {
    e = lecteurSimule({ appareil });
    e.ouvrir({ c: 'CAP-02', a: 'P', n: 0 }); await e.lire(0, 4);
    assert.deepEqual(e.vues(), [attendu], appareil);
  }
  // Arrivée par un lien partagé : la vidéo de l'adresse, ouverte d'elle-même, visiteur venu d'ailleurs
  e = lecteurSimule({ video: 'CAP-04', referrer: 'https://wa.me/' });
  e.ouvrir({ c: 'CAP-04', a: 'P', n: 0 }); await e.lire(0, 3.5);
  e.ouvrir({ c: 'CAP-05', a: 'P', n: 0 }); await e.lire(0, 3.5);
  assert.deepEqual(e.vues().map((a) => a.split('&s=')[1]), ['lien', 'site']);
  e = lecteurSimule({ video: 'CAP-04', referrer: 'https://family.eduweb.ci/' });
  e.ouvrir({ c: 'CAP-04', a: 'P', n: 0 }); await e.lire(0, 3.5);
  assert.equal(e.vues()[0].split('&s=')[1], 'site', 'venu du site lui-même');
  // Réponse lente : la durée part sans l'attendre
  e = lecteurSimule({ differe: true });
  e.ouvrir({ c: 'CAP-07', a: 'P', n: 0 });
  await e.lire(0, 8); e.pause();
  assert.deepEqual(e.durees(), [e.duree(0, 8, 8)]);
  await e.repondre();
  assert.equal(e.affiche('CAP-07'), ' 1 vue');
  assert.deepEqual(e.durees(), [e.duree(0, 8, 8), e.duree(0, 8, 8)], 'renvoyée une fois la ligne créée (premier envoi arrivé avant elle)');
  // Même vidéo rouverte avant la réponse : la nouvelle ouverture continue la même vue
  e = lecteurSimule({ differe: true });
  e.ouvrir({ c: 'CAP-08', a: 'P', n: 0 });
  await e.lire(0, 5);
  e.ouvrir({ c: 'CAP-08', a: 'P', n: 0 });
  await e.lire(0, 40); e.pause();
  await e.repondre();
  assert.equal(e.vues().length, 1);
  assert.deepEqual(e.durees(), [e.duree(0, 5, 5), e.duree(0, 35, 30), e.duree(0, 45, 40), e.duree(0, 45, 40)]);
  // Page rechargée avant la réponse : la page suivante continue la même vue
  e = lecteurSimule({ differe: true });
  e.ouvrir({ c: 'TUT-TP-01', a: 'P', n: 0 });
  await e.lire(0, 3.5); e.emettre('pagehide', 'window');
  const Vr = e.idVue(0);
  const e3 = lecteurSimule({ stock: { ...e.stock } });
  e3.ouvrir({ c: 'TUT-TP-01', a: 'P', n: 0 }); await e3.lire(0, 20); e3.pause();
  assert.deepEqual([e3.vues().length, e3.durees()], [0, ['id=' + Vr + '&s=24&p=20']]);
  // Vue refusée après la réouverture : plus aucune durée sous cet identifiant
  e = lecteurSimule({ statut: 202, differe: true });
  e.ouvrir({ c: 'CAP-09', a: 'P', n: 0 }); await e.lire(0, 5);
  e.ouvrir({ c: 'CAP-09', a: 'P', n: 0 }); await e.lire(0, 10);
  await e.repondre(); e.pause();
  assert.deepEqual(e.durees(), [e.duree(0, 5, 5)]);
  assert.equal(e.stock['mtSeance:CAP-09'], undefined);
  // Deux onglets sur la même vue : les temps s'ajoutent, les secondes vues se réunissent
  const commun = {};
  const A = lecteurSimule({ stockPartage: commun }), B = lecteurSimule({ stockPartage: commun });
  A.ouvrir({ c: 'CAP-02', a: 'P', n: 0 }); await A.lire(0, 10); A.pause();
  B.ouvrir({ c: 'CAP-02', a: 'P', n: 0 });
  await A.lire(10.25, 40); A.pause();
  await B.lire(50, 60); B.pause();
  assert.equal(B.vues().length, 0, 'pas de seconde vue');
  assert.deepEqual(A.durees(), [A.duree(0, 10, 10), A.duree(0, 40, 40)]);
  assert.deepEqual(B.durees(), ['id=' + A.idVue(0) + '&s=50&p=50'], '40 s de A + 10 s de B ; secondes 0 à 39 et 50 à 59');
  // Onglet resté sur une vue plus ancienne : il n'écrase pas le repère de la vue en cours
  const partage = {};
  const vieil = lecteurSimule({ stockPartage: partage }), neuf = lecteurSimule({ stockPartage: partage });
  vieil.ouvrir({ c: 'CAP-04', a: 'P', n: 0 }); await vieil.lire(0, 20); vieil.pause();
  partage['mtVue:CAP-04'] = String(Date.now() - 7 * 3600 * 1000); // 7 h plus tard
  neuf.ouvrir({ c: 'CAP-04', a: 'P', n: 0 }); await neuf.lire(0, 20); neuf.pause();
  assert.equal(neuf.vues().length, 1, 'nouvelle vue dans l’autre onglet');
  neuf.ouvrir({ c: 'CAP-05', a: 'P', n: 0 });
  vieil.document.visibilityState = 'hidden'; vieil.emettre('visibilitychange', 'document'); vieil.emettre('pagehide', 'window');
  assert.equal(JSON.parse(partage['mtSeance:CAP-04']).id, neuf.idVue(0), 'repère de la nouvelle vue intact');
  neuf.ouvrir({ c: 'CAP-04', a: 'P', n: 0 }); await neuf.lire(20.25, 50); neuf.pause();
  assert.equal(neuf.durees().at(-1), neuf.duree(0, 50, 50));
  // Séance ouverte avant que la vue soit comptée dans un autre onglet : elle rejoint cette vue
  const ensemble = {};
  const T1 = lecteurSimule({ stockPartage: ensemble }), T2 = lecteurSimule({ stockPartage: ensemble });
  T1.ouvrir({ c: 'CAP-06', a: 'P', n: 0 }); T2.ouvrir({ c: 'CAP-06', a: 'P', n: 0 });
  await T1.lire(0, 10); T1.pause();
  await T2.lire(0, 40); T2.pause();
  assert.equal(T2.vues().length, 0);
  assert.equal(T2.durees().at(-1), 'id=' + T1.idVue(0) + '&s=50&p=40', '10 s + 40 s ; secondes 0 à 39');
  // Repère de séance de plus de 6 h : jamais repris (même fermé avant les 3 s)
  const sept = Date.now() - 7 * 3600 * 1000;
  e = lecteurSimule({ stock: { 'mtVue:CAP-07': String(sept), 'mtSeance:CAP-07': JSON.stringify({ id: 'vancienne0000000000000003', m: sept, s: 100, c: '1' }) } });
  e.ouvrir({ c: 'CAP-07', a: 'P', n: 0 }); await e.lire(0, 2); e.pause(); e.emettre('pagehide', 'window');
  assert.deepEqual([e.vues().length, e.durees()], [0, []]);
  // Navigation privée (stockage refusé) : la même vue continue dans la page
  e = lecteurSimule({ sansStockage: true });
  e.ouvrir({ c: 'CAP-01', a: 'P', n: 0 }); await e.lire(0, 4); e.pause();
  e.ouvrir({ c: 'CAP-01', a: 'P', n: 0 }); await e.lire(4.25, 10); e.pause();
  assert.deepEqual([e.vues().length, e.durees()], [1, [e.duree(0, 4, 4), e.duree(0, 10, 10)]]);
});

test('accueil : bandeau de la médiathèque, avec des vidéos publiques déjà parues', () => avecCalendrier(() => {
  const a = mt.apercuAccueil(d('2027-01-01T18:00:00Z'));
  assert.equal(a.videos.length, 3);
  assert.ok(a.videos.every((v) => !v.code.startsWith('PUB-LEC')), 'aucun parcours avant sa date');
  assert.ok(a.videos.every((v) => data.VIDEOS.find((x) => x.code === v.code && x.acces === 'P' && !x.masque)));
  assert.equal(mt.apercuAccueil(d('2027-01-21T12:00:00Z')).videos[0].code, 'PUB-LEC-04', 'la leçon de PC 3e en tête dès sa parution');
  const vue = require('fs').readFileSync(path.join(__dirname, '..', 'views', 'index.ejs'), 'utf8');
  assert.match(vue, /href="\/mediatheque" class="btn btn--amber btn--lg">🎬 Médiathèque/, 'bouton dans le haut de l’accueil');
  assert.match(vue, /<section class="mt-accueil"/, 'bandeau sous le haut de page');
}));

test('rubrique « Actualités » en tête, bloc d’offre après la première rubrique pédagogique', async () => {
  assert.equal(data.RUBRIQUES[0].prefixe, 'ANN');
  const h = await rendre('2027-01-01T15:00:00Z');
  const titres = titresRubriques(h);
  assert.equal(titres[0], 'Actualités');
  const offre = h.indexOf('<section class="mt-offre">'), actualites = h.indexOf('>Actualités</a></h2>'), deuxieme = h.indexOf('>' + titres[1] + '</a></h2>');
  assert.ok(actualites < deuxieme && deuxieme < offre, 'offre après la première rubrique pédagogique');
});

// ─── Adresses de partage (demande de l'utilisateur, 1er janvier 2027) ───
test('adresses de partage : une par rubrique et une par vidéo, uniques et stables', () => {
  assert.equal(mt.adresseVideo({ code: 'TUT-TP-06', titre: 'L’électrolyse de l’eau' }), '/mediatheque/video/tut-tp-06-l-electrolyse-de-l-eau');
  assert.equal(mt.adresseVideo({ code: 'ANN-02', titre: 'Tests et jeux : le calendrier 2027' }), '/mediatheque/video/ann-02-tests-et-jeux-le-calendrier-2027');
  assert.equal(mt.codeDeReference('cap-09-du-petrole-brut-au-carburant'), 'CAP-09');
  assert.equal(mt.codeDeReference('pub-lec-01'), 'PUB-LEC-01');
  assert.equal(mt.codeDeReference('capsules'), null);
  assert.equal(mt.codeDeReference('tut-tp-06-l-électrolyse-de-l-eau'), 'TUT-TP-06', 'adresse retapée avec un accent');
  assert.equal(mt.codeDeReference('cap-01-le-pendule…'), 'CAP-01', 'adresse coupée');
  assert.equal(mt.codeDeReference('tut-tp-061'), null);
  const slugs = data.RUBRIQUES.map((r) => r.slug);
  assert.ok(slugs.every((x) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(x)), 'slugs simples');
  assert.equal(new Set(slugs).size, slugs.length, 'slugs de rubrique uniques');
  assert.ok(!slugs.includes('video') && !slugs.includes('vignette') && !slugs.includes('vue'), 'aucun slug ne masque une autre adresse');
  const adresses = data.VIDEOS.map(mt.adresseVideo);
  assert.equal(new Set(adresses).size, adresses.length, 'adresses de vidéo uniques');
  data.VIDEOS.forEach((v) => assert.equal(mt.codeDeReference(mt.adresseVideo(v).split('/').pop()), v.code, v.code + ' : adresse relue'));
});

test('adresse de vidéo : ouvre la vidéo parue ; ancienne adresse → nouvelle ; sinon retour à la médiathèque', () => avecCalendrier(() => {
  const JOUR = d('2027-01-01T15:00:00Z');
  const l = mt.visibles(JOUR, MEDIAS);
  const ok = mt.cible(l, { ref: 'tut-tp-06-l-electrolyse-de-l-eau' }, JOUR);
  assert.equal(ok.video.code, 'TUT-TP-06');
  assert.deepEqual(mt.cible(l, { ref: 'tut-tp-06' }, JOUR), { rediriger: '/mediatheque/video/tut-tp-06-l-electrolyse-de-l-eau', statut: 301 }, 'titre absent ou changé');
  assert.deepEqual(mt.cible(l, { ref: 'TUT-TP-06-l-electrolyse-de-l-eau' }, JOUR), { rediriger: '/mediatheque/video/tut-tp-06-l-electrolyse-de-l-eau', statut: 301 });
  // Pas encore parue (parcours de leçon avant sa date), sans fichier, supprimée ou inconnue : rien n'est dit
  const retour = { rediriger: '/mediatheque', statut: 302 };
  assert.deepEqual(mt.cible(l, { ref: 'pub-lec-01-la-phrase' }, JOUR), retour, 'parcours avant sa date');
  assert.deepEqual(mt.cible(l, { ref: 'cap-07' }, d('2027-01-01T15:00:00Z')), { indisponible: 'video', video: null, rubrique: null }, 'parue mais sans fichier (panne du stockage) : l’adresse est gardée');
  assert.equal(mt.cible([], { ref: 'tut-tp-06-l-electrolyse-de-l-eau' }, JOUR).indisponible, 'video', 'stockage vide');
  assert.equal(mt.cible([], { rub: 'capsules' }, JOUR).indisponible, 'rubrique', 'rubrique, stockage vide');
  assert.deepEqual(mt.cible([], { ref: 'pub-lec-01-la-phrase' }, d('2027-01-01T15:00:00Z')), retour, 'panne ou non : rien avant la date');
  assert.deepEqual(mt.cible(l, { ref: 'pub-dis-01' }, JOUR), retour, 'supprimée');
  assert.deepEqual(mt.cible(l, { ref: 'nimporte-quoi' }, JOUR), retour);
  assert.equal(mt.cible(mt.visibles(d('2027-01-07T12:00:00Z'), MEDIAS), { ref: 'pub-lec-01-la-phrase' }, d('2027-01-07T12:00:00Z')).video.code, 'PUB-LEC-01', 'à sa date');
  assert.deepEqual(mt.cible(mt.visibles(d('2027-06-06T00:00:00Z'), MEDIAS), { ref: mt.adresseVideo(data.VIDEOS.find((v) => v.code === 'ANN-02')).split('/').pop() }, d('2027-06-06T00:00:00Z')), retour, 'annonce retirée');
}));

test('adresse de rubrique : rubrique choisie ; inconnue → 404 ; vide → médiathèque', () => avecCalendrier(() => {
  const JOUR = d('2027-01-01T15:00:00Z');
  const l = mt.visibles(JOUR, MEDIAS);
  assert.equal(mt.cible(l, { rub: 'capsules' }, JOUR).rubrique.prefixe, 'CAP');
  assert.deepEqual(mt.cible(l, { rub: 'Capsules' }, JOUR), { rediriger: '/mediatheque/capsules', statut: 301 });
  assert.equal(mt.cible(l, { rub: 'inconnue' }, JOUR), null);
  assert.equal(mt.cible(l, { rub: 'vue' }, JOUR), null, 'GET /mediatheque/vue : 404');
  assert.deepEqual(mt.cible(l, { rub: 'visite-une-lecon-complete' }, d('2027-01-01T15:00:00Z')), { rediriger: '/mediatheque', statut: 302 }, 'avant la première vidéo');
  assert.deepEqual(mt.cible(l, { rub: 'lecons-filmees' }, d('2027-01-01T15:00:00Z')), { rediriger: '/mediatheque', statut: 302 }, 'ancienne adresse, avant la première vidéo');
  assert.equal(mt.cible(mt.visibles(d('2027-01-07T12:00:00Z'), MEDIAS), { rub: 'visite-une-lecon-complete' }, d('2027-01-07T12:00:00Z')).rubrique.prefixe, 'PUB-LEC');
}));

test('page : liens de partage, rubrique choisie par l’adresse, vidéo ouverte par l’adresse', async () => {
  const h = await rendre('2027-01-01T15:00:00Z');
  assert.match(h, /<a href="\/mediatheque\/capsules" data-rub-lien="CAP">Capsules<\/a>/);
  assert.match(h, /data-partage="\/mediatheque\/capsules" data-titre="Capsules — Médiathèque EduWeb"/);
  assert.match(h, /<h3 class="mt-carte__t"><a href="\/mediatheque\/video\/tut-tp-06-l-electrolyse-de-l-eau" data-c="TUT-TP-06">L’électrolyse de l’eau<\/a><\/h3>/);
  assert.match(h, /id="mtPartage" hidden/);
  assert.match(h, /data-rub="" data-url="\/mediatheque" data-titre="Médiathèque" aria-pressed="true">Tout</);
  assert.doesNotMatch(h, /class="mt-rubrique"[^>]* hidden>/, 'aucune rubrique cachée sans choix');
  const cap = await rendre('2027-01-01T15:00:00Z', { rub: 'capsules' });
  assert.match(cap, /data-rub="" data-url="\/mediatheque" data-titre="Médiathèque" aria-pressed="false">Tout</);
  assert.match(cap, /data-rub="CAP" data-url="\/mediatheque\/capsules" data-titre="Capsules — Médiathèque EduWeb" aria-pressed="true">Capsules</);
  assert.match(cap, /data-rub="TUT-TP" id="tp-pas-a-pas" hidden>/);
  assert.doesNotMatch(cap, /data-rub="CAP" id="capsules" hidden>/);
  assert.equal((cap.match(/<section class="mt-offre">/g) || []).length, 1, 'un seul bloc d’offre');
  assert.ok(cap.indexOf('id="capsules"') < cap.indexOf('<section class="mt-offre">'), 'offre après la rubrique choisie');
  const ann = await rendre('2027-01-01T15:00:00Z', { rub: 'actualites' });
  assert.equal((ann.match(/<section class="mt-offre">/g) || []).length, 1, 'actualités : le bloc d’offre reste (en fin de liste)');
  const vid = await rendre('2027-01-01T15:00:00Z', { ref: 'tut-tp-06-l-electrolyse-de-l-eau' });
  assert.match(vid, /video: "TUT-TP-06"/);
});

test('aperçu du lien partagé : titre, description, vignette JPEG et adresse absolues', () => {
  const l = mt.visibles(d('2027-01-01T15:00:00Z'), MEDIAS);
  const base = 'https://family.eduweb.ci';
  const v = mt.partage(base, { video: l.find((x) => x.code === 'TUT-TP-06'), liste: l });
  assert.equal(v.url, base + '/mediatheque/video/tut-tp-06-l-electrolyse-de-l-eau');
  assert.equal(v.titre, 'L’électrolyse de l’eau — Médiathèque EduWeb');
  assert.equal(v.image, base + '/mediatheque/vignette/TUT-TP-06.v3.jpg');
  assert.equal(v.type, 'video.other');
  assert.equal(v.description, 'Deux gaz, un rapport de deux. Vidéo gratuite (2 min 55), à regarder sur la médiathèque EduWeb.');
  const r = mt.partage(base, { rubrique: data.RUBRIQUES.find((x) => x.slug === 'capsules'), liste: l });
  assert.equal(r.url, base + '/mediatheque/capsules');
  assert.match(r.description, /^\d+ vidéos à regarder gratuitement : Le pendule élastique · /);
  assert.doesNotMatch(r.description, /[?!»][.,]/, 'pas de double ponctuation');
  // Carte réservée : ni annoncée comme gratuite, ni en vignette
  const reservee = { code: 'TUT-PLT-98', titre: 'Essai réservé', acces: 'R', adresse: '/x' };
  const plt = data.RUBRIQUES.find((x) => x.slug === 'utiliser-la-plateforme');
  const seule = mt.partage(base, { rubrique: plt, liste: [reservee] });
  assert.doesNotMatch(seule.description, /gratuitement|Essai réservé/);
  assert.equal(seule.image, '');
  const p = mt.partage(base, { liste: l, une: mt.aLaUne(l) });
  assert.equal(p.url, base + '/mediatheque');
  assert.match(p.image, /^https:\/\/family\.eduweb\.ci\/mediatheque\/vignette\/[A-Z-]+\d{2}\.v\d+\.jpg$/);
  [v, r, p].forEach((x) => assert.doesNotMatch(JSON.stringify(x), /intelligence artificielle|\bIA\b|drive\.google/i));
});

test('vignette JPEG : produite pour une vidéo du catalogue, rien pour un code inconnu', async () => {
  const jpeg = await mt.vignetteEnJpeg('CAP-01');
  assert.ok(jpeg && jpeg[0] === 0xff && jpeg[1] === 0xd8, 'JPEG');
  assert.equal(await mt.vignetteEnJpeg('XYZ-99'), null);
});

test('accueil : chaque vignette mène à l’adresse de sa vidéo, qui l’ouvre', () => {
  const fs = require('fs');
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'views', 'index.ejs'), 'utf8'), /<a href="<%= v\.adresse %>" class="mt-accueil__vignette"/);
  const quand = d('2027-01-01T15:00:00Z'), l = mt.visibles(quand, MEDIAS);
  const vids = mt.apercuAccueil(quand).videos;
  assert.ok(vids.length >= 3);
  vids.forEach((v) => assert.equal(mt.cible(l, { ref: v.adresse.replace('/mediatheque/video/', '') }, quand).video.code, v.code, v.code));
});

test('vignette JPEG des aperçus : servie avant la session (sans cookie, gardée par le cache)', () => {
  const src = require('fs').readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const montage = src.indexOf("app.use('/mediatheque/vignette', require('./routes/mediatheque-vignette'))");
  assert.ok(montage > 0 && montage < src.indexOf('cookieSession('), 'montée avant cookie-session');
  assert.doesNotMatch(require('fs').readFileSync(path.join(__dirname, '..', 'routes', 'mediatheque.js'), 'utf8'), /router\.get\('\/vignette/);
});

test('compteur de visionnage partout où une vidéo est montrée : cartes, vidéo à la une, lecteur, accueil', async () => {
  const quand = '2027-01-01T15:00:00Z';
  const h = await rendre(quand);
  // Chaque vidéo publique affichée : une carte avec son compteur
  mt.visibles(d(quand), MEDIAS).filter((v) => v.acces === 'P').forEach((v) => assert.match(h, new RegExp('class="mt-vues" data-vues="' + v.code + '"'), v.code + ' : compteur sur la carte'));
  const une = mt.aLaUne(mt.visibles(d(quand), MEDIAS));
  assert.match(h, new RegExp('class="mt-une__vues" data-vues="' + une.video.code + '"><span aria-hidden="true">👁</span> \\d'), 'vidéo à la une');
  assert.match(h, /id="mtDv" data-vues="" hidden><span aria-hidden="true">👁<\/span> <\/span>/, 'compteur du lecteur (rempli à l’ouverture)');
  const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'mediatheque.js'), 'utf8');
  assert.match(js, /dv\.dataset\.vues = x\.a === 'P' \? x\.c : ''/, 'le lecteur suit le compteur de la vidéo ouverte');
  const acc = mt.apercuAccueil(d(quand), 3, { 'TUT-TP-02': 12 });
  assert.equal(acc.videos.find((v) => v.code === 'TUT-TP-02').libelleVues, '12\u00a0vues');
  acc.videos.filter((v) => v.code !== 'TUT-TP-02').forEach((v) => assert.equal(v.libelleVues, '0\u00a0vue'));
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'views', 'index.ejs'), 'utf8'), /class="mt-accueil__vues"><span aria-hidden="true">👁<\/span> <%= v\.libelleVues %>/);
});

test('avant lecture : adresse inconnue ou vidéo non parue, sans lire la base ni le stockage', () => avecCalendrier(() => {
  const JOUR = d('2027-01-01T15:00:00Z');
  assert.equal(mt.avantLecture({ rub: 'wp-login.php' }, JOUR), null);
  assert.equal(mt.avantLecture({ rub: 'vue' }, JOUR), null);
  assert.equal(mt.avantLecture({ rub: 'capsules' }, JOUR), undefined);
  assert.deepEqual(mt.avantLecture({ ref: 'nimporte' }, JOUR), { rediriger: '/mediatheque', statut: 302 });
  assert.deepEqual(mt.avantLecture({ ref: 'pub-lec-05-im-restaurant' }, JOUR), { rediriger: '/mediatheque', statut: 302 }, 'pas encore parue');
  assert.equal(mt.avantLecture({ ref: 'pub-lec-05-im-restaurant' }, d('2027-01-30T12:00:00Z')), undefined, 'à sa date');
  assert.equal(mt.avantLecture({ ref: 'cap-01' }, JOUR), undefined);
}));

test('rubrique dont les cartes visibles sont réservées : son lien de partage mène bien à elle', () => {
  const JOUR = d('2027-02-01T00:00:00Z');
  data.VIDEOS.push({ code: 'PUB-PLT-98', titre: 'Essai réservé', texte: '', cycle: '', discipline: 'EduWeb', cours: '', prix: 0, acces: 'R', duree: '' });
  try {
    const l = mt.visibles(JOUR, MEDIAS);
    assert.equal(mt.cible(l, { rub: 'eduweb-en-bref' }, JOUR).rubrique.prefixe, 'PUB-PLT');
    const p = mt.partage('https://x', { rubrique: data.RUBRIQUES.find((r) => r.prefixe === 'PUB-PLT'), liste: l });
    assert.doesNotMatch(p.description, /gratuitement|Essai réservé/);
  } finally { data.VIDEOS.pop(); }
});

// Aperçus de liens : vignettes JPEG préparées à l'avance (scripts/mediatheque-vignettes-apercu.js)
test('vignette d’aperçu préparée pour chaque vidéo, d’après sa vignette actuelle (à refaire après un remplacement)', async () => {
  const sharp = require('sharp');
  const dossier = path.join(__dirname, '..', 'public', 'images', 'mediatheque');
  const manifeste = JSON.parse(fs.readFileSync(path.join(dossier, 'apercu', 'manifeste.json'), 'utf8'));
  const relancer = ' : node scripts/mediatheque-vignettes-apercu.js';
  assert.deepEqual(Object.keys(manifeste).sort(), data.VIDEOS.map((v) => v.code).sort(), 'une entrée par vidéo' + relancer);
  assert.deepEqual(fs.readdirSync(path.join(dossier, 'apercu')).filter((f) => f.endsWith('.jpg')).sort(), data.VIDEOS.map((v) => v.code + '.jpg').sort(), 'ni manquant ni en trop' + relancer);
  const petit = (f) => sharp(f).flatten({ background: '#ffffff' }).resize(32, 18, { fit: 'fill' }).greyscale().raw().toBuffer();
  for (const v of data.VIDEOS) {
    const jpg = path.join(dossier, 'apercu', v.code + '.jpg');
    const webp = fs.readFileSync(path.join(dossier, v.code + '.webp'));
    assert.deepEqual(manifeste[v.code], { v: v.vignetteV || 1, webp: require('crypto').createHash('sha256').update(webp).digest('hex') }, v.code + ' : vignette remplacée depuis la préparation' + relancer);
    const m = await sharp(jpg).metadata();
    assert.deepEqual([m.format, m.width, m.height], ['jpeg', 640, 360], v.code);
    assert.ok(fs.statSync(jpg).size < 200 * 1024, v.code + ' : moins de 200 Ko (WhatsApp)');
    const [a, b] = await Promise.all([petit(jpg), petit(path.join(dossier, v.code + '.webp'))]);
    const ecart = a.reduce((t, x, i) => t + Math.abs(x - b[i]), 0) / a.length;
    assert.ok(ecart < 8, v.code + ' : aperçu différent de la vignette (écart ' + ecart.toFixed(1) + ') — relancer le script');
  }
});

test('aperçu d’après le catalogue seul : mêmes règles que la page (rien avant la date)', () => avecCalendrier(() => {
  const base = 'https://family.eduweb.ci', JOUR = d('2027-01-01T15:00:00Z');
  const v = mt.apercuCatalogue(base, { ref: 'tut-tp-06-l-electrolyse-de-l-eau' }, JOUR);
  assert.equal(v.video.code, 'TUT-TP-06');
  assert.equal(v.partage.titre, 'L’électrolyse de l’eau — Médiathèque EduWeb');
  assert.equal(v.partage.image, base + '/mediatheque/vignette/TUT-TP-06.v3.jpg');
  assert.deepEqual(mt.apercuCatalogue(base, { ref: 'tut-tp-06' }, JOUR), { rediriger: '/mediatheque/video/tut-tp-06-l-electrolyse-de-l-eau', statut: 301 });
  assert.deepEqual(mt.apercuCatalogue(base, { ref: 'pub-lec-05-im-restaurant' }, JOUR), { rediriger: '/mediatheque', statut: 302 });
  assert.equal(mt.apercuCatalogue(base, { ref: 'pub-lec-05-im-restaurant' }, d('2027-01-30T12:00:00Z')).partage.url, base + '/mediatheque/video/pub-lec-05-im-restaurant');
  assert.equal(mt.apercuCatalogue(base, { rub: 'inconnue' }, JOUR), null);
  assert.deepEqual(mt.apercuCatalogue(base, { rub: 'visite-une-lecon-complete' }, JOUR), { rediriger: '/mediatheque', statut: 302 });
  assert.equal(mt.apercuCatalogue(base, { rub: 'capsules' }, JOUR).partage.url, base + '/mediatheque/capsules');
  assert.deepEqual(mt.apercuCatalogue(base, { rub: 'Capsules' }, JOUR), { rediriger: '/mediatheque/capsules', statut: 301 });
  assert.deepEqual(mt.apercuCatalogue(base, { rub: 'eduweb-en-bref' }, JOUR), { rediriger: '/mediatheque', statut: 302 }, 'rubrique vide');
  assert.equal(mt.apercuCatalogue(base, { rub: 'decouvrir-une-discipline' }, JOUR).partage.url, base + '/mediatheque/decouvrir-une-discipline', 'PUB-DIS-02 et 04 revenues le 2 janvier 2027');
  // PUB-DIS-04 : un abonnement ouvre une classe, pas les 13 TP (3 en CE1, 2 en CE2, 4 en CM1, 4 en CM2)
  const micro = data.VIDEOS.find((v) => v.code === 'PUB-DIS-04');
  assert.match(micro.texte, /de 2 à 4 dans le cours de chaque classe/);
  assert.equal(micro.prix, data.TARIFS.primaire);
  assert.match(mt.apercuCatalogue(base, {}, JOUR).partage.image, /\/mediatheque\/vignette\/TUT-TP-02\.v1\.jpg$/);
}));

test('page d’aperçu des robots : balises complètes, sans rien d’autre à charger', async () => {
  const base = 'https://family.eduweb.ci';
  const a = mt.apercuCatalogue(base, { ref: 'cap-09-du-petrole-brut-au-carburant' }, d('2027-01-01T15:00:00Z'));
  const h = await ejs.renderFile(path.join(__dirname, '..', 'views', 'mediatheque-apercu.ejs'), { title: a.partage.titre, partage: a.partage });
  for (const p of ['og:title', 'og:description', 'og:url', 'og:image', 'og:image:secure_url', 'og:image:width', 'og:image:height']) assert.match(h, new RegExp('property="' + p + '" content="[^"]+"'), p);
  assert.match(h, /<meta name="twitter:image" content="https:\/\/family\.eduweb\.ci\/mediatheque\/vignette\/CAP-09\.v1\.jpg">/);
  assert.match(h, /<link rel="canonical" href="https:\/\/family\.eduweb\.ci\/mediatheque\/video\/cap-09-du-petrole-brut-au-carburant">/);
  assert.doesNotMatch(h, /<script|stylesheet|blob\.vercel|\.mp4/, 'ni script, ni style, ni fichier vidéo');
  assert.ok(h.indexOf('og:image') < 1500, 'balises en tête de page');
  assert.match(h, /<a href="https:\/\/family\.eduweb\.ci\/mediatheque\/video\/cap-09-du-petrole-brut-au-carburant\?lecteur">/, 'visiteur arrivé là par erreur : vers la vraie page');
});

test('rubrique dont les cartes visibles sont réservées : l’aperçu mène aussi à elle', () => {
  const JOUR = d('2027-02-01T00:00:00Z');
  data.VIDEOS.push({ code: 'PUB-PLT-98', titre: 'Essai réservé', texte: '', cycle: '', discipline: 'EduWeb', cours: '', prix: 0, acces: 'R', duree: '' });
  try {
    const a = mt.apercuCatalogue('https://x', { rub: 'eduweb-en-bref' }, JOUR);
    assert.equal(a.rubrique.prefixe, 'PUB-PLT');
    assert.doesNotMatch(a.partage.description, /Essai réservé/);
    assert.equal(a.partage.image, '', 'pas de vignette de carte réservée');
  } finally { data.VIDEOS.pop(); }
});

test('vignette remplacée sans relancer le script : jamais l’ancien aperçu, conversion de l’actuelle', async () => {
  const sharp = require('sharp');
  const prete = fs.readFileSync(path.join(__dirname, '..', 'public', 'images', 'mediatheque', 'apercu', 'CAP-02.jpg'));
  assert.ok((await mt.vignetteEnJpeg('CAP-02')).equals(prete), 'version actuelle : fichier préparé');
  const v = data.VIDEOS.find((x) => x.code === 'CAP-02'), avant = v.vignetteV;
  v.vignetteV = (avant || 1) + 1;
  try {
    assert.equal(mt.vignetteJpeg('CAP-02'), '/mediatheque/vignette/CAP-02.v' + v.vignetteV + '.jpg');
    const j = await mt.vignetteEnJpeg('CAP-02');
    assert.ok(!j.equals(prete), 'fichier préparé pour une autre version : pas servi');
    const m = await sharp(j).metadata();
    assert.deepEqual([m.format, m.width, m.height], ['jpeg', 640, 360]);
  } finally { if (avant === undefined) delete v.vignetteV; else v.vignetteV = avant; }
});

test('« Visite une leçon complète » : Littéraire puis Scientifique, et par niveau à l’intérieur (demande de l’utilisateur)', async () => {
  const JOUR = d('2027-01-02T12:00:00Z');
  const r = mt.rubriques(mt.visibles(JOUR, MEDIAS)).find((x) => x.prefixe === 'PUB-LEC');
  const plan = r.groupes.map((f) => [f.titre, f.niveaux.map((g) => [g.niveau, codes(g.videos)])]);
  assert.deepEqual(plan, [
    ['Littéraire', [['6e', ['PUB-LEC-01']], ['5e', ['PUB-LEC-02']], ['2nde', ['PUB-LEC-05']], ['Terminale', ['PUB-LEC-07', 'PUB-LEC-08', 'PUB-LEC-09']]]],
    ['Scientifique', [['4e', ['PUB-LEC-03']], ['3e', ['PUB-LEC-04']], ['1re', ['PUB-LEC-06']]]],
  ]);
  // Chaque visite de leçon a une grande catégorie et un niveau connus (jamais rangée dans « Autres »)
  data.VIDEOS.filter((v) => v.code.startsWith('PUB-LEC')).forEach((v) => {
    assert.ok(data.NIVEAUX.includes(v.niveau), v.code + ' : niveau');
    assert.ok(data.FAMILLES.some((f) => f.disciplines.includes(v.discipline)), v.code + ' : discipline classée');
  });
  // Une vidéo hors des listes n'est jamais perdue : discipline inconnue, ou discipline connue à un niveau inconnu
  const horsListes = [{ ...r.videos[0], code: 'PUB-LEC-98', discipline: 'Musique', niveau: '3e' }, { ...r.videos[0], code: 'PUB-LEC-99', discipline: 'Philosophie', niveau: 'Licence' }];
  const rAutres = mt.rubriques([r.videos[0], ...horsListes])[0];
  assert.deepEqual(rAutres.groupes.map((f) => [f.titre, f.niveaux.map((g) => [g.niveau, codes(g.videos)])]),
    [['Littéraire', [['6e', ['PUB-LEC-01']]]], ['Autres', [['', ['PUB-LEC-98', 'PUB-LEC-99']]]]]);
  const hAutres = await ejs.renderFile(path.join(__dirname, '..', 'views', 'mediatheque.ejs'), {
    rubriques: [rAutres], une: null, disciplines: [], nombre: 3, rubActive: '', videoActive: '', titrePage: 'Médiathèque', lecteur: '[]',
    tarifs: data.TARIFS, eschool: data.ESCHOOL, fcfa: mt.fcfa, libelleVues: mt.libelleVues, v: () => 'test',
  });
  const blocAutres = hAutres.slice(hAutres.indexOf('<h3 class="mt-famille__t">Autres</h3>'));
  assert.ok(hAutres.includes('<h3 class="mt-famille__t">Autres</h3>'));
  assert.deepEqual([...blocAutres.matchAll(/<article class="mt-carte" data-c="([^"]+)"/g)].map((m) => m[1]), ['PUB-LEC-98', 'PUB-LEC-99'], 'rendues sous « Autres »');
  assert.doesNotMatch(blocAutres.slice(0, blocAutres.indexOf('<article')), /mt-niveau__t/, '« Autres » : sans titre de niveau');
  // Page : titres dans l'ordre, cartes sous leur niveau ; les autres rubriques ne sont pas classées
  const h = await rendre('2027-01-02T12:00:00Z');
  const sec = h.slice(h.indexOf('id="visite-une-lecon-complete"'), h.indexOf('id="capsules"'));
  assert.deepEqual([...sec.matchAll(/<h3 class="mt-famille__t">([^<]+)<\/h3>/g)].map((m) => m[1]), ['Littéraire', 'Scientifique']);
  assert.deepEqual([...sec.matchAll(/<h4 class="mt-niveau__t">([^<]+)<\/h4>/g)].map((m) => m[1]), ['6e', '5e', '2nde', 'Terminale', '4e', '3e', '1re']);
  assert.deepEqual([...sec.matchAll(/<article class="mt-carte" data-c="([^"]+)"/g)].map((m) => m[1]),
    ['PUB-LEC-01', 'PUB-LEC-02', 'PUB-LEC-05', 'PUB-LEC-07', 'PUB-LEC-08', 'PUB-LEC-09', 'PUB-LEC-03', 'PUB-LEC-04', 'PUB-LEC-06']);
  assert.match(sec, /<h5 class="mt-carte__t"><a href="\/mediatheque\/video\/pub-lec-01-la-phrase"/, 'titre de carte sous les niveaux');
  assert.equal((sec.match(/data-bloc/g) || []).length, 2 + 7, 'catégories et niveaux cachés par le filtre s’ils sont vides');
  assert.doesNotMatch(h.slice(h.indexOf('id="capsules"')), /mt-famille/, 'capsules : sans classement');
  const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'mediatheque.js'), 'utf8');
  assert.match(js, /querySelectorAll\('\[data-bloc\]'\)\.forEach\(function \(b\) \{ b\.hidden = !b\.querySelector\('\.mt-carte:not\(\[hidden\]\)'\); \}\)/);
  const iCartes = js.indexOf('carte.hidden = !ok;'), iBlocs = js.indexOf("querySelectorAll('[data-bloc]')"), iRub = js.indexOf('sec.hidden = !vus;');
  assert.ok(iCartes > 0 && iCartes < iBlocs && iBlocs < iRub, 'blocs calculés après le filtre des cartes, avant la rubrique');
  // Titres de carte sous les niveaux (h5) : même police que les autres titres de carte (h3)
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'style.css'), 'utf8'), /\.mt-carte__t \{ font-size: 1\.16rem; font-family: var\(--font-title\); font-weight: 600; line-height: 1\.2; \}/);
});

test('« Pourquoi s’abonner » : élèves, enseignants, encadreurs pédagogiques, aux tarifs de l’utilisateur', async () => {
  const h = await rendre('2027-01-02T12:00:00Z');
  const debut = h.indexOf('<section class="mt-publics" id="pourquoi-s-abonner"');
  assert.ok(debut > 0 && debut < h.indexOf('<section class="mt-etapes" id="abo">'), 'avant les étapes de l’abonnement');
  const sec = h.slice(debut, h.indexOf('</section>', debut)).replace(/[\u00a0\u202f]/g, ' ');
  assert.deepEqual([...sec.matchAll(/<h3><span aria-hidden="true">[^<]+<\/span> ([^<]+)<\/h3>/g)].map((m) => m[1]), ['Élèves', 'Enseignants', 'Encadreurs pédagogiques']);
  assert.match(sec, /Inspecteurs pédagogiques \(Encadreurs d’APFC\) et Conseillers pédagogiques d’IEPP/);
  assert.match(sec, /abonnement annuel \(12 mois\)/);
  // Tarifs de data/mediatheque.js (fixés par l'utilisateur le 12 décembre 2026)
  assert.deepEqual(data.TARIFS, { primaire: 15000, cycle1: 5000, cycle2: 10000, enseignant: { cycle1: 15000, cycle2: 20000 } });
  assert.match(sec, /<b>5 000 FCFA<\/b> par discipline de la 6e à la 3e, <b>10 000 FCFA<\/b> de la 2nde à la Terminale, <b>15 000 FCFA<\/b> par classe au primaire/);
  assert.match(sec, /Tarif enseignant du secondaire : <b>15 000 FCFA<\/b> par discipline et par niveau de la 6e à la 3e, <b>20 000 FCFA<\/b> de la 2nde à la Terminale\. Au primaire, un seul tarif pour tous : <b>15 000 FCFA<\/b> par classe\./);
  assert.match(sec, /<li>Au secondaire, le cours complet de votre discipline et de votre niveau, avec un accès enseignant\.<\/li>/, 'accès enseignant : au secondaire seulement');
  // Calculateur : primaire limité aux niveaux qui ont des contenus
  const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'mediatheque.js'), 'utf8');
  assert.match(js, /var P1 = \['CE1', 'CE2', 'CM1', 'CM2'\]/);
  assert.doesNotMatch(js, /'CP1'|'CP2'|Maternelle'/);
  assert.match(sec, /Inspecteurs d’APFC : le parcours de l’enseignant, dans des groupes qui vous sont propres/);
  // Encadreurs d'APFC : mêmes tarifs que les enseignants du secondaire (rappel de l'utilisateur, 2 janvier 2027)
  const encadreurs = sec.slice(sec.indexOf('Encadreurs pédagogiques</h3>'));
  assert.match(encadreurs, /Encadreurs d’APFC : mêmes tarifs que les enseignants du secondaire, <b>15 000 FCFA<\/b> par discipline et par niveau de la 6e à la 3e, <b>20 000 FCFA<\/b> de la 2nde à la Terminale\. Conseillers pédagogiques d’IEPP : <b>15 000 FCFA<\/b> par classe au primaire\./);
  assert.match(sec, /du CE1 au CM2 \(Maternelle, CP1 et CP2 à venir\)/, 'primaire : seuls les niveaux qui ont des contenus');
  assert.match(sec, new RegExp('<a class="btn btn--primary" target="_blank" rel="noopener" href="' + data.ESCHOOL.inscription + '">Créer un compte gratuit et choisir son statut</a>'));
  assert.match(sec, /<button type="button" class="btn btn--ghost" data-c="TUT-PLT-02">Voir comment choisir son statut<\/button>/, 'vidéo du statut, en ligne');
  assert.doesNotMatch(sec, /\bIA\b|intelligence artificielle|télécharg/i);
  // Sans la vidéo du statut en ligne : pas de bouton qui n'ouvrirait rien
  const sans = await ejs.renderFile(path.join(__dirname, '..', 'views', 'mediatheque.ejs'), {
    rubriques: [], une: null, disciplines: [], nombre: 0, rubActive: '', videoActive: '', titrePage: 'Médiathèque', lecteur: '[]',
    tarifs: data.TARIFS, eschool: data.ESCHOOL, fcfa: mt.fcfa, libelleVues: mt.libelleVues, v: () => 'test',
  });
  assert.match(sans, /id="pourquoi-s-abonner"/);
  assert.doesNotMatch(sans, /data-c="TUT-PLT-02"/);
});

test('boutons « Abonne-toi » : vers le cours de la vidéo, trois étapes, « J’ai déjà un compte » (demande relayée par le hub E-School)', async () => {
  // Numéros de cours : donnée de chaque vidéo (lus par le hub le 2 janvier 2027), jamais déduits du libellé
  const S = (a, c, d) => [['1re A', a], ['1re C', c], ['1re D', d]];
  const T = [['Terminale C', 158], ['Terminale D', 159]];
  assert.deepEqual(Object.fromEntries(data.VIDEOS.filter((v) => v.eschool).map((v) => [v.code, v.eschool])), {
    'PUB-LEC-01': 204, 'PUB-LEC-02': 180, 'PUB-LEC-03': 162, 'PUB-LEC-04': 157, 'PUB-LEC-05': 220, 'PUB-LEC-06': 175,
    'PUB-LEC-07': 131, 'PUB-LEC-08': 215, 'PUB-LEC-09': 216,
    'CAP-01': S(145, 146, 147), 'CAP-02': T, 'CAP-03': [['1re C', 146], ['1re D', 147]], 'CAP-04': 148, 'CAP-05': 152, 'CAP-06': T, 'CAP-07': 144, 'CAP-08': 157, 'CAP-09': S(145, 146, 147),
    'PUB-DIS-02': 215,
    'TUT-TP-01': 5, 'TUT-TP-02': S(145, 146, 147), 'TUT-TP-03': 51, 'TUT-TP-04': T, 'TUT-TP-05': 157, 'TUT-TP-06': 157, 'TUT-TP-07': 152,
  });
  // Liste du hub (libellé du cours → numéro) : le numéro de chaque vidéo doit être celui du cours qu'elle affiche
  const HUB = {
    'Allemand 2nde': 220, 'Anglais 5e': 180, 'Français 6e': 204, 'Histoire-Géographie Terminale': 131, 'Mathématiques 4e': 162,
    'Philosophie Terminale A': 215, 'Philosophie Terminale C, D, E': 216,
    'Physique-Chimie 6e': 156, 'Physique-Chimie 5e': 148, 'Physique-Chimie 4e': 152, 'Physique-Chimie 3e': 157,
    'Physique-Chimie 2nde A': 143, 'Physique-Chimie 2nde C': 144, 'Physique-Chimie 1re A': 145, 'Physique-Chimie 1re C': 146,
    'Physique-Chimie 1re D': 147, 'Physique-Chimie Terminale C': 158, 'Physique-Chimie Terminale D': 159,
    'SVT 6e': 178, 'SVT 5e': 174, 'SVT 4e': 173, 'SVT 3e': 170, 'SVT 2nde A': 171, 'SVT 2nde C': 172, 'SVT 1re A': 175,
    'SVT 1re C': 176, 'SVT 1re D': 177, 'SVT Terminale A': 141, 'SVT Terminale C': 142, 'SVT Terminale D': 51,
    'Cours du CE1': 5, // confirmé par le hub le 2 janvier 2027 (relevés du Primaire)
  };
  for (const v of data.VIDEOS.filter((x) => x.eschool)) {
    if (typeof v.eschool === 'number') assert.equal(HUB[v.cours], v.eschool, v.code + ' « ' + v.cours + ' »');
    else for (const [serie, n] of v.eschool) assert.equal(HUB[v.discipline + ' ' + serie], n, v.code + ' ' + serie);
    if (Array.isArray(v.eschool)) {
      // Séries du niveau affiché ; si le libellé nomme des séries (« 1re C et D »), exactement celles-là
      const apres = v.cours.slice(v.discipline.length + 1);
      const niveau = apres.split(' ')[0];
      assert.ok(v.cours.startsWith(v.discipline + ' ') && v.eschool.every(([serie]) => serie.startsWith(niveau + ' ')), v.code + ' : séries du niveau affiché');
      const nommees = apres.slice(niveau.length).split(/,|\bet\b/).map((x) => x.trim()).filter(Boolean);
      if (nommees.length) assert.deepEqual(v.eschool.map(([serie]) => serie.slice(niveau.length + 1)), nommees, v.code + ' : séries du libellé');
    }
  }
  // Sans numéro sûr : inscription générale (Physique-Chimie sans niveau, « un cours »)
  for (const c of ['TUT-PLT-01', 'TUT-PLT-02']) assert.equal(data.VIDEOS.find((v) => v.code === c).eschool, undefined, c);
  assert.equal(data.ESCHOOL.cours, 'https://e-school.eduweb.ci/enrol/index.php?id=');

  const h = await rendre('2027-01-02T12:00:00Z');
  const carte = (code) => { const i = h.indexOf('<article class="mt-carte" data-c="' + code + '"'); return h.slice(i, h.indexOf('</article>', i)); };
  const ETAPES = '<ol class="mt-abo__etapes"><li>Crée ton compte.</li><li>Confirme ton courriel.</li><li>Paie l’abonnement annuel : ton cours s’ouvre dès que le paiement est validé.</li></ol>';
  // Un seul cours : bouton, trois étapes, « J'ai déjà un compte », même adresse
  const c9 = carte('PUB-LEC-09');
  const u9 = 'https://e-school.eduweb.ci/enrol/index.php?id=216';
  assert.ok(c9.includes('<div class="mt-abo"><a class="btn btn--primary mt-cta" target="_blank" rel="noopener" href="' + u9 + '">Abonne-toi : Philosophie Terminale C, D, E</a>' + ETAPES
    + '<a class="mt-abo__compte" target="_blank" rel="noopener" href="' + u9 + '" aria-label="J’ai déjà un compte : Philosophie Terminale C, D, E">J’ai déjà un compte</a></div>'));
  // Chaque carte rendue porte l'adresse de son cours (ou de chacune de ses séries)
  for (const v of data.VIDEOS.filter((x) => x.eschool && h.includes('data-c="' + x.code + '"'))) {
    const ids = typeof v.eschool === 'number' ? [v.eschool] : v.eschool.map((x) => x[1]);
    const rendus = [...carte(v.code).matchAll(/enrol\/index\.php\?id=(\d+)/g)].map((m) => Number(m[1]));
    assert.deepEqual([...new Set(rendus)], ids, v.code);
    assert.doesNotMatch(carte(v.code), /signup\.php/, v.code);
  }
  assert.doesNotMatch(c9, /signup\.php/);
  // CE1 (n° 5, confirmé par le hub) : bouton, étapes et « J'ai déjà un compte » vers le cours
  const u5 = 'https://e-school.eduweb.ci/enrol/index.php?id=5';
  assert.ok(carte('TUT-TP-01').includes('<div class="mt-abo"><a class="btn btn--primary mt-cta" target="_blank" rel="noopener" href="' + u5 + '">Abonne-toi : Cours du CE1</a>' + ETAPES
    + '<a class="mt-abo__compte" target="_blank" rel="noopener" href="' + u5 + '" aria-label="J’ai déjà un compte : Cours du CE1">J’ai déjà un compte</a></div>'));
  assert.match(carte('TUT-TP-01'), /🔒 Le TP à faire est réservé aux abonnés/);
  // Plusieurs séries : un bouton par série, nom complet pour les lecteurs d'écran
  const c1 = carte('CAP-01');
  assert.match(c1, /<div class="mt-abo__t">Abonne-toi : Physique-Chimie 1re, choisis ta série :<\/div>/);
  assert.deepEqual([...c1.matchAll(/<a class="btn btn--primary mt-cta" target="_blank" rel="noopener" href="https:\/\/e-school\.eduweb\.ci\/enrol\/index\.php\?id=(\d+)" aria-label="([^"]+)">([^<]+)<\/a>/g)].map((m) => [m[1], m[2], m[3]]),
    [['145', 'Abonne-toi : Physique-Chimie 1re A', '1re A'], ['146', 'Abonne-toi : Physique-Chimie 1re C', '1re C'], ['147', 'Abonne-toi : Physique-Chimie 1re D', '1re D']]);
  assert.ok(c1.includes(ETAPES + '<div class="mt-abo__compte">Déjà un compte ? Choisis aussi ta série ci-dessus.</div></div>'));
  const c4 = carte('TUT-TP-04');
  assert.deepEqual([...c4.slice(c4.indexOf('<div class="mt-abo">')).matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]), ['Abonne-toi : Physique-Chimie Terminale C', 'Abonne-toi : Physique-Chimie Terminale D']);
  // Inchangés : inscription générale, participation aux jeux
  // CAP-03 (Harmattan) : « Champ électrostatique » en 1re C et 1re D seulement (demande de l'utilisateur relayée par le hub)
  const c3 = carte('CAP-03');
  assert.match(c3, /<div class="mt-abo__t">Abonne-toi : Physique-Chimie 1re C et D, choisis ta série :<\/div>/);
  assert.deepEqual([...c3.matchAll(/<a class="btn btn--primary mt-cta" target="_blank" rel="noopener" href="https:\/\/e-school\.eduweb\.ci\/enrol\/index\.php\?id=(\d+)" aria-label="([^"]+)">([^<]+)<\/a>/g)].map((m) => [m[1], m[2], m[3]]),
    [['146', 'Abonne-toi : Physique-Chimie 1re C', '1re C'], ['147', 'Abonne-toi : Physique-Chimie 1re D', '1re D']]);
  assert.ok(c3.includes(ETAPES + '<div class="mt-abo__compte">Déjà un compte ? Choisis aussi ta série ci-dessus.</div></div>'));
  assert.match(c3, /<b>10\u00a0000\u00a0FCFA<\/b> · abonnement annuel/);
  assert.doesNotMatch(c3, /signup\.php|id=145/);
  assert.match(carte('TUT-PLT-02'), /href="https:\/\/e-school\.eduweb\.ci\/login\/signup\.php">Abonne-toi à un cours<\/a>/);
  assert.match(carte('ANN-02'), /href="https:\/\/e-school\.eduweb\.ci\/login\/signup\.php">Crée ton compte pour participer<\/a>/);
  // Liens généraux contrôlés, inchangés
  assert.match(h, /Déjà inscrit \? <a class="mt-lien-clair" target="_blank" rel="noopener" href="https:\/\/e-school\.eduweb\.ci\/login\/index\.php">Connecte-toi<\/a>/);
  assert.match(h, /<a class="btn btn--primary mt-cta" target="_blank" rel="noopener" href="https:\/\/e-school\.eduweb\.ci\/login\/index\.php">Continuer sur E-School EduWeb<\/a>/);
  // Lecteur et écran de fin : le bloc de la carte, repris tel quel (écran de fin sans les étapes)
  const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'mediatheque.js'), 'utf8');
  assert.match(js, /var bloc = document\.querySelector\('\.mt-carte\[data-c="' \+ x\.c \+ '"\] \.mt-abo'\);/);
  assert.match(js, /\$\('mtDa'\)\.innerHTML = res\(x\) \+ prix\(x\) \+ cta\(x\) \+/);
  assert.match(js, /\$\('mtFa'\)\.innerHTML = cta\(cur, 'btn--amber', true\);/);
});

test('« Leçons filmées » n’apparaît plus nulle part, liens partagés compris (demande de l’utilisateur, 2 janvier 2027)', async () => {
  const base = 'https://family.eduweb.ci';
  const l = mt.visibles(d('2027-01-02T12:00:00Z'), MEDIAS);
  const p = mt.partage(base, { liste: l });
  assert.equal(p.titre, 'Médiathèque EduWeb : visites de leçon complète, capsules et TP');
  assert.match(p.description, /^Visites de leçon complète, capsules et TP virtuels/);
  const textes = [JSON.stringify(p), await rendre('2027-01-02T12:00:00Z')];
  for (const f of ['routes/mediatheque.js', 'services/mediatheque.js', 'views/index.ejs', 'views/mediatheque.ejs', 'views/mediatheque-apercu.ejs']) {
    textes.push(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));
  }
  for (const t of textes) assert.doesNotMatch(t, /le[çc]ons? film[ée]es?/i);
});

// Mini-DOM pour exécuter cta() de public/js/mediatheque.js sur le bloc rendu d'une carte
function miniDom(html) {
  const el = (tag, attrs, parentNode) => {
    const n = { tag, attrs, children: [], parentNode };
    n.classList = {
      add: (c) => { n.attrs.class = (n.attrs.class ? n.attrs.class + ' ' : '') + c; },
      remove: (c) => { n.attrs.class = (n.attrs.class || '').split(' ').filter((x) => x && x !== c).join(' '); },
    };
    n.querySelectorAll = (sel) => { const out = []; const k = sel.slice(1); (function f(x) { for (const c of x.children || []) { if (c.attrs && (c.attrs.class || '').split(' ').includes(k)) out.push(c); f(c); } })(n); return out; };
    n.removeChild = (c) => { n.children = n.children.filter((x) => x !== c); };
    n.cloneNode = () => { const copie = (x, p) => { if (x.text !== undefined) return { text: x.text, parentNode: p }; const y = el(x.tag, { ...x.attrs }, p); y.children = x.children.map((c) => copie(c, y)); return y; }; return copie(n, null); };
    Object.defineProperty(n, 'outerHTML', { get: () => { const ser = (x) => x.text !== undefined ? x.text : '<' + x.tag + Object.entries(x.attrs).map(([a, v]) => ' ' + a + '="' + v + '"').join('') + '>' + x.children.map(ser).join('') + '</' + x.tag + '>'; return ser(n); } });
    return n;
  };
  const racine = el('#', {}, null); let cur = racine; let m;
  const re = /<(\/?)([a-z0-9]+)((?:\s+[a-z-]+="[^"]*")*)\s*>|([^<]+)/gi;
  while ((m = re.exec(html))) {
    if (m[4] !== undefined) { cur.children.push({ text: m[4], parentNode: cur }); continue; }
    if (m[1]) { cur = cur.parentNode; continue; }
    const attrs = {}; for (const a of m[3].matchAll(/([a-z-]+)="([^"]*)"/gi)) attrs[a[1]] = a[2];
    const n = el(m[2], attrs, cur); cur.children.push(n); cur = n;
  }
  return racine.children[0];
}

test('lecteur et écran de fin : cta() reprend le bloc « Abonne-toi » de la carte (écran de fin ambre, sans les étapes)', async () => {
  const h = await rendre('2027-01-02T12:00:00Z');
  const blocDe = (code) => {
    const i = h.indexOf('<article class="mt-carte" data-c="' + code + '"'); if (i < 0) return null;
    const a = h.indexOf('<div class="mt-abo">', i); if (a < 0 || a > h.indexOf('</article>', i)) return null;
    let n = 0; const re = /<(\/?)div\b[^>]*>/g; re.lastIndex = a; let m;
    while ((m = re.exec(h))) { n += m[1] ? -1 : 1; if (!n) return h.slice(a, re.lastIndex); }
    return null;
  };
  const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'mediatheque.js'), 'utf8').replace(/\r\n/g, '\n');
  const src = js.slice(js.indexOf('  function cta(x, classe, court) {'), js.indexOf('\n  function ouvrir('));
  const document = { querySelector: (sel) => { const m = /^\.mt-carte\[data-c="([^"]+)"\] \.mt-abo$/.exec(sel); const b = m && blocDe(m[1]); return b ? miniDom(b) : null; } };
  const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const cta = new Function('document', 'esc', 'S', src + '\nreturn cta;')(document, esc, data.ESCHOOL.inscription);
  // Lecteur : le bloc tel quel
  const b9 = blocDe('PUB-LEC-09');
  assert.ok(b9);
  assert.equal(cta({ c: 'PUB-LEC-09', co: 'Philosophie Terminale C, D, E' }), b9);
  // Écran de fin : sans les étapes, boutons ambre, « J'ai déjà un compte » gardé
  const fin9 = cta({ c: 'PUB-LEC-09', co: 'Philosophie Terminale C, D, E' }, 'btn--amber', true);
  assert.doesNotMatch(fin9, /mt-abo__etapes|btn--primary|signup\.php/);
  assert.match(fin9, /<a class="btn mt-cta btn--amber" target="_blank" rel="noopener" href="https:\/\/e-school\.eduweb\.ci\/enrol\/index\.php\?id=216">Abonne-toi : Philosophie Terminale C, D, E<\/a>/);
  assert.match(fin9, /href="https:\/\/e-school\.eduweb\.ci\/enrol\/index\.php\?id=216" aria-label="[^"]+">J’ai déjà un compte<\/a>/);
  const fin1 = cta({ c: 'CAP-01', co: 'Physique-Chimie 1re' }, 'btn--amber', true);
  assert.deepEqual([...fin1.matchAll(/class="btn mt-cta btn--amber"[^>]*id=(\d+)"/g)].map((m) => m[1]), ['145', '146', '147']);
  assert.match(fin1, /Déjà un compte \? Choisis aussi ta série ci-dessus\./);
  assert.doesNotMatch(fin1, /mt-abo__etapes/);
  assert.ok(cta({ c: 'CAP-01', co: 'Physique-Chimie 1re' }).includes('<ol class="mt-abo__etapes">'), 'étapes gardées dans le lecteur');
  // Sans bloc (pas de numéro sûr) : l'inscription générale, comme avant
  assert.equal(cta({ c: 'TUT-PLT-02', co: 'un cours' }), '<a class="btn btn--primary mt-cta" target="_blank" rel="noopener" href="https://e-school.eduweb.ci/login/signup.php">Abonne-toi à un cours</a>');
  assert.equal(blocDe('TUT-PLT-02'), null);
});

test('statistiques : vue détaillée enregistrée sans adresse IP ni nom, genre et rôle du compte connecté seulement', async () => {
  assert.equal(mt.enSecondes('4:07'), 247);
  assert.equal(mt.enSecondes('0:52'), 52);
  assert.equal(mt.enSecondes('x'), 0);
  assert.equal(mt.appareilDe('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148'), 'telephone');
  assert.equal(mt.appareilDe('Mozilla/5.0 (Linux; Android 13; SM-A135F) Chrome/120 Mobile Safari/537.36'), 'telephone');
  assert.equal(mt.appareilDe('Mozilla/5.0 (Linux; Android 13; SM-X200) Chrome/120 Safari/537.36'), 'tablette');
  assert.equal(mt.appareilDe('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)'), 'tablette');
  assert.equal(mt.appareilDe('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0'), 'ordinateur');
  // iPad récent : se présente comme un Mac ; la page envoie l'indice « tablette » (écran tactile)
  const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
  assert.equal(mt.appareilDe(ipad), 'ordinateur');
  assert.equal(mt.appareilDe(ipad, 'tablette'), 'tablette');
  assert.equal(mt.appareilDe('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'tablette'), 'ordinateur', 'indice accepté pour un Mac ou « X11; Linux » seulement');
  const tabOrdi = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  assert.equal(mt.appareilDe(tabOrdi, 'tablette'), 'tablette', 'grande tablette Android dans Chrome (site pour ordinateur)');
  assert.equal(mt.appareilDe(tabOrdi), 'ordinateur');
  assert.equal(mt.appareilDe('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) Chrome/131.0', 'tablette'), 'ordinateur', 'Chromebook');
  assert.equal(mt.appareilDe('Mozilla/5.0 (Linux; Android 13; SM-A135F) Mobile', 'tablette'), 'telephone');
  const crees = [];
  let panne = false;
  const prisma = {
    user: { findUnique: async ({ where }) => (where.id === 'u1' ? { gender: 'Femme', role: 'parent' } : where.id === 'u2' ? { gender: 'Autre', role: 'coach' } : null) },
    vueVideo: { create: async ({ data: d }) => { if (panne) throw new Error('table absente'); crees.push(d); return { id: 'ckvue00000000000' + crees.length }; } },
  };
  const quand = d('2027-01-10T09:00:00Z');
  const id = await mt.enregistrerVue(prisma, { code: 'PUB-LEC-09', format: 'V', source: 'lien', pays: 'ci', ua: 'Android 13 Mobile', utilisateur: { id: 'u1' }, maintenant: quand });
  assert.equal(id, 'ckvue000000000001');
  assert.deepEqual(crees[0], { code: 'PUB-LEC-09', creeLe: quand, duree: 247, pays: 'CI', appareil: 'telephone', format: 'V', source: 'lien', genre: 'Femme', role: 'parent' });
  await mt.enregistrerVue(prisma, { code: 'CAP-01', format: 'X', source: 'ailleurs', pays: 'XX', ua: '', utilisateur: { id: 'u2' }, maintenant: quand });
  assert.deepEqual(crees[1], { code: 'CAP-01', creeLe: quand, duree: 52, pays: null, appareil: 'ordinateur', format: null, source: null, genre: null, role: 'coach' });
  await mt.enregistrerVue(prisma, { code: 'CAP-01', maintenant: quand });
  assert.equal(crees[2].genre, null); assert.equal(crees[2].role, null);
  // Identifiant choisi par la page : « v » et 24 caractères ; sinon celui de la base
  await mt.enregistrerVue(prisma, { id: 'v' + 'k'.repeat(24), code: 'CAP-01', maintenant: quand });
  assert.equal(crees[3].id, 'v' + 'k'.repeat(24));
  for (const id of ['v' + 'k'.repeat(23), 'v' + 'K'.repeat(24), 'x' + 'k'.repeat(24), 'v' + 'k'.repeat(25), { a: 1 }]) {
    await mt.enregistrerVue(prisma, { id, code: 'CAP-01', maintenant: quand });
    assert.equal('id' in crees.at(-1), false, JSON.stringify(id));
  }
  assert.ok(crees.every((c) => !('ip' in c) && !('userId' in c) && !('nom' in c)), 'ni adresse IP ni compte enregistrés');
  assert.equal(await mt.enregistrerVue(prisma, { code: 'INCONNU-01', maintenant: quand }), null);
  panne = true;
  assert.equal(await mt.enregistrerVue(prisma, { code: 'CAP-01', maintenant: quand }), null, 'table absente : pas d’erreur');
});

test('statistiques : temps regardé et part vue, toujours croissants, bornés, acceptés 24 h', async () => {
  const L = (duree, x = {}) => ({ duree, creeLe: d('2027-01-10T09:00:00Z'), secondes: 0, couvert: 0, ...x });
  const lignes = { ckvue000000000001: L(52), ckvue000000000002: L(0), ckvue000000000003: L(247) };
  let conflits = 0;
  const prisma = { vueVideo: {
    findUnique: async ({ where }) => (lignes[where.id] ? { ...lignes[where.id] } : null),
    updateMany: async ({ where, data: x }) => {
      const l = lignes[where.id];
      if (conflits > 0) { conflits--; l.secondes += 1; return { count: 0 }; } // envoi simultané : la ligne a changé
      if (!l || l.secondes !== where.secondes || l.couvert !== where.couvert) return { count: 0 };
      Object.assign(l, x); return { count: 1 };
    },
  } };
  const noter = (id, s, p, h = '2027-01-10T09:05:00Z') => mt.noterDuree(prisma, { id, secondes: s, couvert: p, maintenant: d(h) });
  const etat = (id) => [lignes[id].secondes, lignes[id].couvert];
  assert.equal(await noter('ckvue000000000001', 30, 25), true);
  assert.deepEqual(etat('ckvue000000000001'), [30, 25]);
  assert.equal(await noter('ckvue000000000001', 20, 10), false, 'jamais en baisse');
  assert.deepEqual(etat('ckvue000000000001'), [30, 25]);
  assert.equal(await noter('ckvue000000000001', 40), true, 'part vue absente : gardée');
  assert.deepEqual(etat('ckvue000000000001'), [40, 25]);
  assert.equal(await noter('ckvue000000000001', 500, 500), true);
  assert.deepEqual(etat('ckvue000000000001'), [156, 52], 'bornés à 3 fois 52 s et à 52 s');
  assert.equal(await noter('ckvue000000000002', 100, 100), true);
  assert.deepEqual(etat('ckvue000000000002'), [60, 60], 'durée inconnue : 60 s au plus');
  assert.equal(await noter('ckvue000000000003', 10, 50), true);
  assert.deepEqual(etat('ckvue000000000003'), [10, 10], 'part vue jamais plus grande que le temps regardé');
  conflits = 1;
  assert.equal(await noter('ckvue000000000003', 30, 30), true, 'envoi simultané : relu puis enregistré');
  assert.deepEqual(etat('ckvue000000000003'), [30, 30]);
  assert.equal(await noter('ckvue000000000003', 60, 60, '2027-01-11T09:00:01Z'), false, 'plus de 24 h après');
  assert.deepEqual(etat('ckvue000000000003'), [30, 30]);
  assert.equal(await noter('ckvue000000000003', 60, 60, '2027-01-11T08:59:59Z'), true, 'juste avant 24 h');
  // Vidéo de plus de 80 min : 4 h au plus
  lignes.ckvue000000000004 = L(6000);
  assert.equal(await noter('ckvue000000000004', 30000, 7000), true);
  assert.deepEqual(etat('ckvue000000000004'), [14400, 6000]);
  for (const [id, s] of [['ckvue000000000001', 'x'], ['ckvue000000000001', -5], ['court', 10], ['', 10], ['ckvue-00000000001', 10], ['ckvue000000000009', 10]]) {
    assert.equal(await noter(id, s, 1), false, JSON.stringify([id, s]));
  }
  const panne = { vueVideo: { findUnique: async () => { throw new Error('table absente'); } } };
  assert.equal(await mt.noterDuree(panne, { id: 'ckvue000000000001', secondes: 10 }), false, 'table absente : pas d’erreur');
});

test('statistiques : tableaux de la page d’administration (totaux, pays, genre, appareil, jours, vidéos)', async () => {
  const L = (code, quand, secondes, couvert, duree, x = {}) => ({ code, creeLe: d(quand), secondes, couvert, duree, pays: null, appareil: null, format: null, source: null, genre: null, role: null, ...x });
  const lignes = [
    L('CAP-01', '2027-01-09T10:00:00Z', 52, 52, 52, { pays: 'CI', appareil: 'telephone', format: 'V', source: 'lien' }),
    L('CAP-01', '2027-01-10T10:00:00Z', 60, 26, 52, { pays: 'CI', appareil: 'telephone', genre: 'Femme', role: 'parent', format: 'V', source: 'site' }),
    L('PUB-LEC-09', '2027-01-10T10:00:00Z', 247, 240, 247, { pays: 'FR', appareil: 'ordinateur', genre: 'Homme', role: 'coach', format: 'H', source: 'site' }),
    L('PUB-LEC-09', '2027-01-10T10:00:00Z', 0, 0, 247),
  ];
  const s = mt.statistiques(lignes, { compteurs: { 'CAP-01': 5, 'PUB-LEC-09': 3, 'ANN-02': 2 }, maintenant: d('2027-01-10T12:00:00Z'), jours: 7 });
  assert.equal(s.total.compteur, 10);
  assert.equal(s.total.vues, 4);
  assert.equal(s.total.videos, 2);
  assert.equal(s.total.secondes, 359);
  assert.equal(s.total.moyenne, 89.75);
  assert.equal(s.total.taux, (1 + 0.5 + 240 / 247 + 0) / 4, 'part vue : secondes distinctes (revoir ne compte pas)');
  assert.equal(s.total.completes, 2, 'la vue de 60 s qui n’a vu que la moitié de la vidéo n’est pas complète');
  assert.deepEqual(s.parPays.map((p) => [p.cle, p.vues]), [['CI', 2], ['FR', 1], ['', 1]]);
  assert.match(s.parPays[0].libelle, /🇨🇮 Côte d.Ivoire/);
  assert.equal(s.parPays[0].part, 0.5);
  assert.deepEqual(s.parGenre.map((g) => [g.cle, g.vues]), [['', 2], ['Femme', 1], ['Homme', 1]]);
  assert.match(s.parGenre[0].libelle, /^Non renseigné/);
  assert.deepEqual(s.parRole.map((g) => [g.libelle, g.vues]), [['Visiteur non connecté', 2], ['Coach', 1], ['Parent', 1]]);
  assert.deepEqual(s.parAppareil.map((g) => [g.libelle, g.vues]), [['Téléphone', 2], ['Ordinateur', 1], ['Inconnu', 1]]);
  assert.deepEqual(s.parSource.map((g) => [g.cle, g.vues]), [['site', 2], ['lien', 1], ['', 1]]);
  assert.deepEqual(s.parRubrique.map((g) => [g.libelle, g.vues]), [['Capsules', 2], ['Visite une leçon complète', 2]]);
  assert.deepEqual(s.parJour.map((j) => j.jour), ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10']);
  assert.deepEqual(s.parJour.slice(-2).map((j) => [j.vues, j.secondes]), [[1, 52], [3, 307]]);
  const cap = s.parVideo.find((v) => v.code === 'CAP-01');
  assert.deepEqual([cap.compteur, cap.vues, cap.secondes, cap.moyenne, cap.taux, cap.completes, cap.rubrique], [5, 2, 112, 56, 0.75, 1, 'Capsules']);
  assert.ok(s.parVideo.find((v) => v.code === 'ANN-02' && v.compteur === 2 && v.vues === 0), 'vidéo sans vue détaillée : son compteur reste montré');
  assert.equal(s.parVideo.length, data.VIDEOS.filter((v) => !v.masque && !v.publieLe).length, 'toutes les vidéos visibles');
  // Période de N jours : du minuit (GMT) du premier jour à maintenant ; totaux et graphique sur les mêmes vues
  assert.equal(mt.debutPeriode(d('2027-01-10T15:00:00Z'), 7).toISOString(), '2027-01-04T00:00:00.000Z');
  assert.equal(mt.debutPeriode(d('2027-01-10T00:00:00Z'), 1).toISOString(), '2027-01-10T00:00:00.000Z');
  // « Depuis le début » : jours du calendrier depuis le jour de la première vue (même s'il est plus tôt dans la journée)
  const tard = [L('CAP-01', '2027-01-03T23:00:00Z', 5, 5, 52), L('CAP-01', '2027-01-04T00:30:00Z', 5, 5, 52)];
  const t = mt.statistiques(tard, { maintenant: d('2027-01-04T01:00:00Z') });
  assert.deepEqual(t.parJour.map((j) => [j.jour, j.vues]), [['2027-01-03', 1], ['2027-01-04', 1]]);
  assert.equal(t.total.premiere.toISOString(), '2027-01-03T23:00:00.000Z');
  assert.equal(mt.statistiques(lignes, { maintenant: d('2027-01-10T12:00:00Z') }).parJour.length, 2);
  assert.equal(mt.statistiques([L('CAP-01', '2025-01-01T10:00:00Z', 5, 5, 52)], { maintenant: d('2027-01-10T12:00:00Z') }).parJour.length, 366, 'un an au plus');
  const neuf = mt.statistiques([L('CAP-01', '2027-01-10T10:00:00Z', 90, 90, 100, { role: 'candidat' }), L('CAP-01', '2027-01-10T10:00:00Z', 89, 89, 100)], { maintenant: d('2027-01-10T12:00:00Z') });
  assert.equal(neuf.total.completes, 1, '90 % pile : complète ; 89 % : non');
  assert.ok(neuf.parRole.some((g) => g.libelle === 'Candidat (tests psychotechniques)'));
  assert.deepEqual(mt.statistiques([], {}).parJour, []);
  // Beaucoup de vues : pas de dépassement de pile (jusqu'à 200 000 lignes lues)
  const beaucoup = Array.from({ length: 200000 }, (_, i) => ({ code: 'CAP-01', creeLe: new Date(Date.UTC(2027, 0, 1) + i * 1000), secondes: 10, couvert: 10, duree: 52 }));
  const b = mt.statistiques(beaucoup, { maintenant: d('2027-01-10T12:00:00Z') });
  assert.equal(b.total.vues, 200000);
  assert.equal(b.total.premiere.toISOString(), '2027-01-01T00:00:00.000Z');
  assert.equal(mt.dureeLisible(45).replace(/\u00a0/g, ' '), '45 s');
  assert.equal(mt.dureeLisible(247).replace(/\u00a0/g, ' '), '4 min 07 s');
  assert.equal(mt.dureeLisible(7500).replace(/\u00a0/g, ' '), '2 h 05 min');
  // Page d'administration
  const rendu = (locals) => ejs.renderFile(path.join(__dirname, '..', 'views', 'admin', 'mediatheque.ejs'),
    { periode: '7', jours: 7, indisponible: '', compteursIndisponibles: false, tronque: false, maxVues: 200000, dureeLisible: mt.dureeLisible, dateAdmin: (x) => new Date(x).toISOString().slice(0, 10), ...locals });
  const h = await rendu({ stats: s });
  for (const x of ['Vues au compteur (toutes)', 'Pays', 'Genre (comptes connectés)', 'Appareil', 'Par vidéo', 'Vues par jour', 'aucune adresse IP ni aucun nom', 'Part moyenne de la vidéo vue']) assert.ok(h.includes(x), x);
  assert.match(h, /kpi__value">10</);
  assert.match(h, /aria-current="page">7 derniers jours/);
  assert.doesNotMatch(h, /\bIA\b|intelligence artificielle|momentanément/i);
  assert.match(await rendu({ stats: s, tronque: true }), /Seules les 200\u00a0000 vues les plus récentes|Seules les 200 000 vues les plus récentes/);
  // Réservée aux administrateurs (permission des contenus), lien dans leur menu
  const admin = fs.readFileSync(path.join(__dirname, '..', 'routes', 'admin.js'), 'utf8');
  assert.match(admin, /router\.use\(requireRole\('admin'\)\);[\s\S]*router\.get\('\/mediatheque', requirePerm\('loterie'\)/);
  assert.match(admin, /creeLe: \{ gte: mt\.debutPeriode\(maintenant, jours\) \}/, 'période : mêmes bornes que le graphique');
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'views', 'partials', 'header.ejs'), 'utf8'), /hasPerm\(currentUser, 'loterie'\)[\s\S]{0,600}href="\/admin\/mediatheque"/);
  // Table pas encore créée / base injoignable / compteurs illisibles : dit clairement, jamais « 0 » trompeur
  const vide = await rendu({ stats: mt.statistiques([], { compteurs: { 'CAP-01': 5 }, jours: 7, maintenant: d('2027-01-10T12:00:00Z') }), indisponible: 'table' });
  assert.match(vide, /pas encore enregistrées/);
  assert.match(vide, /kpi__value">5</);
  assert.match(vide, /kpi__value">—<\/div><div class="kpi__label">Vues détaillées/);
  assert.match(vide, /kpi__value">—<\/div><div class="kpi__label">Temps total regardé/);
  assert.doesNotMatch(vide, /Vues par jour|au plus haut/, 'pas de graphique de zéros');
  for (const carte of ['Vidéos vues', 'Durée moyenne par vue', 'Part moyenne', 'Vues complètes']) assert.match(vide, new RegExp('kpi__value">—</div><div class="kpi__label">' + carte), carte);
  assert.doesNotMatch(vide, /Aucune vue détaillée\.|<h2>Pays<\/h2>/, 'pas de tableaux de répartition vides');
  assert.match(vide, /<td>Capsules<\/td>\s*<td>5<\/td>\s*<td>—<\/td>/, 'par vidéo : compteur lu, vues de la période « — »');
  const sansRien = await rendu({ stats: mt.statistiques([], { compteurs: { 'CAP-01': 5 } }), compteursIndisponibles: true, indisponible: 'base' });
  assert.match(sansRien, /<td>Capsules<\/td>\s*<td>—<\/td>\s*<td>—<\/td>/, 'compteurs illisibles : « — »');
  assert.doesNotMatch(sansRien, /<td>Capsules<\/td>\s*<td>\d/, 'aucun compteur chiffré');
  const rien = await rendu({ stats: mt.statistiques([], { jours: 7, maintenant: d('2027-01-10T12:00:00Z') }) });
  assert.doesNotMatch(rien, /Vues par jour/, 'aucune vue sur la période : pas de graphique');
  assert.match(rien, /kpi__value">0<\/div><div class="kpi__label">Vues détaillées/, 'table lisible, aucune vue : 0 exact');
  assert.match(await rendu({ stats: mt.statistiques([], {}), indisponible: 'base' }), /n'ont pas pu être lues \(base momentanément injoignable\)/);
  const sansCompteurs = await rendu({ stats: mt.statistiques([], {}), compteursIndisponibles: true });
  assert.match(sansCompteurs, /compteurs n'ont pas pu être lus/);
  assert.match(sansCompteurs, /kpi__value">—<\/div><div class="kpi__label">Vues au compteur/);
  // Compteurs en mode strict : l'erreur remonte (la page le dit au lieu d'afficher 0)
  const enPanne = { siteStat: { findMany: async () => { throw new Error('P1001'); } } };
  await assert.rejects(mt.vues(enPanne, { strict: true }), /P1001/);
  assert.equal(typeof (await mt.vues(enPanne)), 'object', 'page publique : jamais d’erreur');
});
