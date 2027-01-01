// Médiathèque EduWeb (/mediatheque) : règles de l'utilisateur vérifiées sur le catalogue et la page.
// - vidéos ouvertes à tous, TP interactifs réservés aux abonnés (aucun lien vers un TP) ;
// - atelier des élèves-professeurs jamais publié ; pas de lecteur vide ;
// - parcours de leçon à leur date (12 h GMT) ; aucune adresse de fichier avant la date ;
// - « abonnement annuel », bouton d'inscription, « © EduWeb – reproduction interdite », pas de
//   téléchargement, aucune mention d'IA ni de lien Drive.
// Exécution : npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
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

test('parcours de leçon : chacun à sa date de publication sur les réseaux, à 12 h GMT', () => {
  const lec = (quand) => codes(mt.visibles(d(quand), MEDIAS)).filter((c) => c.startsWith('PUB-LEC'));
  assert.deepEqual(lec('2027-01-01T15:00:00Z'), []);
  assert.deepEqual(lec('2027-01-07T11:59:59Z'), []);
  assert.deepEqual(lec('2027-01-07T12:00:00Z'), ['PUB-LEC-01']);
  assert.deepEqual(lec('2027-01-21T11:59:00Z'), ['PUB-LEC-01', 'PUB-LEC-03', 'PUB-LEC-07']);
  assert.deepEqual(lec('2027-01-21T12:00:00Z'), ['PUB-LEC-01', 'PUB-LEC-03', 'PUB-LEC-04', 'PUB-LEC-07']);
  assert.equal(lec('2027-01-30T12:00:00Z').length, 8);
  const calendrier = Object.fromEntries(data.VIDEOS.filter((v) => v.publieLe).map((v) => [v.code, v.publieLe.slice(0, 10)]));
  assert.deepEqual(calendrier, {
    'PUB-LEC-01': '2027-01-07', 'PUB-LEC-03': '2027-01-11', 'PUB-LEC-07': '2027-01-18', 'PUB-LEC-04': '2027-01-21',
    'PUB-LEC-02': '2027-01-23', 'PUB-LEC-06': '2027-01-26', 'PUB-LEC-08': '2027-01-28', 'PUB-LEC-05': '2027-01-30',
  }, 'calendrier Metricool de janvier 2027');
});

// Vidéos non conformes supprimées de la médiathèque (fiche, vignette et fichier) le 1er janvier 2027
// Les cinq vidéos à refaire sont revenues dans leur nouvelle version (TUT-TP-05, 06, 07, TUT-PLT-01, 03)
const SUPPRIMEES = ['TUT-PLT-04', 'PUB-PLT-01', 'PUB-PLT-02', 'ANN-01', 'PUB-DIS-01', 'PUB-DIS-02', 'PUB-DIS-03', 'PUB-DIS-04'];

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
  assert.equal(data.VIDEOS.length, 28, '22 vidéos conformes, les 5 refaites et la vidéo des jeux');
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

test('vidéo à la une : la leçon de PC 3e dès sa parution, sinon le TP de distillation', () => {
  assert.equal(mt.aLaUne(mt.visibles(d('2027-01-01T15:00:00Z'), MEDIAS)).video.code, 'TUT-TP-02');
  const une = mt.aLaUne(mt.visibles(d('2027-01-21T12:00:00Z'), MEDIAS));
  assert.equal(une.video.code, 'PUB-LEC-04');
  assert.equal(une.image, '/images/mediatheque/une.webp?v=1');
});

function rendre(quand) {
  const liste = mt.visibles(d(quand), MEDIAS).map((v) => ({ ...v, vues: v.code === 'CAP-01' ? 1234 : v.code === 'CAP-02' ? 1 : 0 }));
  const lecteur = liste.map((v) => ({ c: v.code, t: v.titre, p: v.texte, y: v.cycle, d: v.discipline, co: v.cours, px: v.prix, a: v.acces, h: v.h, v: v.v, m: v.duree, cta: v.cta || '' }));
  return ejs.renderFile(path.join(__dirname, '..', 'views', 'mediatheque.ejs'), {
    rubriques: mt.rubriques(liste), une: mt.aLaUne(liste), disciplines: mt.disciplines(liste), nombre: liste.length,
    lecteur: JSON.stringify(lecteur).replace(/</g, '\\u003c'), tarifs: data.TARIFS, eschool: data.ESCHOOL, fcfa: mt.fcfa, libelleVues: mt.libelleVues, v: () => 'test',
  });
}

test('page : inscription toujours proposée, abonnement annuel, mention de protection, pas de téléchargement', async () => {
  const h = await rendre('2027-01-01T15:00:00Z');
  assert.match(h, /class="mt-bas"><a class="btn btn--primary" target="_blank" rel="noopener" href="https:\/\/e-school\.eduweb\.ci\/login\/signup\.php">Crée ton compte et abonne-toi<\/a>/);
  assert.ok((h.match(/abonnement annuel/g) || []).length >= 10, '« abonnement annuel » précisé');
  assert.doesNotMatch(h, /pour 12 mois</, 'jamais le seul « pour 12 mois » sous un prix');
  assert.match(h, /© EduWeb – reproduction interdite/);
  assert.doesNotMatch(h, /\sdownload[\s=>]/, 'aucun bouton de téléchargement');
  assert.match(h, /controlslist="nodownload noremoteplayback"/);
  assert.doesNotMatch(h, /drive\.google|elevenlabs|intelligence artificielle|\bIA\b|file:\/\//i);
  // Aucun lien vers un TP ou un cours d'E-School : seulement l'inscription et la connexion
  const eschool = [...new Set((h.match(/https:\/\/e-school\.eduweb\.ci[^"'\s<]*/g) || []))].sort();
  assert.deepEqual(eschool, ['https://e-school.eduweb.ci/login/index.php', 'https://e-school.eduweb.ci/login/signup.php']);
  assert.match(h, /🔒 Le TP à faire est réservé aux abonnés/);
  assert.match(h, /<b>5\u00a0000\u00a0FCFA<\/b> · abonnement annuel/);
});

test('page : rien d’un parcours de leçon avant sa date, pas même son adresse de fichier', async () => {
  const avant = await rendre('2027-01-06T12:00:00Z');
  assert.doesNotMatch(avant, /PUB-LEC|La phrase|Leçons filmées/);
  const apres = await rendre('2027-01-07T12:00:00Z');
  assert.match(apres, /PUB-LEC-01_H-x\.mp4/);
  assert.match(apres, /<h2 class="mt-rub">Leçons filmées<\/h2>/);
  assert.doesNotMatch(apres, /PUB-LEC-0[2-8]/);
});

test('compteur de visionnage : affiché sur chaque vidéo publique, pas sur la carte fermée', async () => {
  const h = await rendre('2027-01-01T15:00:00Z');
  assert.match(h, /data-vues="CAP-01" data-n="1234"><span aria-hidden="true">👁<\/span> 1\u00a0234\u00a0vues</);
  assert.match(h, /data-vues="CAP-02" data-n="1"><span aria-hidden="true">👁<\/span> 1\u00a0vue</);
  assert.match(h, /data-vues="CAP-03" data-n="0"><span aria-hidden="true">👁<\/span> 0\u00a0vue</);
  assert.doesNotMatch(h, /data-vues="TUT-PLT-04"/);
});

test('compteur de visionnage : une vue par vidéo publique et parue, pas deux fois de suite par connexion', async () => {
  const lignes = {};
  const prisma = { siteStat: {
    upsert: async ({ where, create, update }) => { lignes[where.id] = lignes[where.id] ? lignes[where.id] + update.visits.increment : create.visits; },
    findMany: async ({ where }) => Object.entries(lignes).filter(([id]) => id.startsWith(where.id.startsWith)).map(([id, visits]) => ({ id, visits })),
  } };
  const quand = d('2027-01-10T09:00:00Z');
  const vue = (code, ip, maintenant = quand) => mt.compterVue(prisma, { code, ip, maintenant, lesMedias: MEDIAS });
  assert.equal(await vue('CAP-01', '1.1.1.1'), true);
  assert.equal(await vue('CAP-01', '1.1.1.1'), false, 'même connexion, aussitôt après');
  assert.equal(await vue('CAP-01', '2.2.2.2'), true, 'autre connexion');
  assert.equal(await vue('CAP-01', '1.1.1.1', new Date(quand.getTime() + 11 * 60 * 1000)), true, 'dix minutes plus tard');
  assert.equal(await vue('PUB-DIS-01', '1.1.1.1'), false, 'vidéo supprimée : jamais comptée');
  assert.equal(await vue('PUB-LEC-04', '1.1.1.1'), false, 'parcours pas encore paru');
  assert.equal(await vue('CAP-07', '1.1.1.1'), false, 'vidéo sans fichier');
  assert.equal(await vue('site', '1.1.1.1'), false, 'code inconnu (la ligne « site » de SiteStat n’est jamais touchée)');
  assert.deepEqual(lignes, { 'video:CAP-01': 3 });
  assert.deepEqual(await mt.vues(prisma), { 'CAP-01': 3 });
});


test('accueil : bandeau de la médiathèque, avec des vidéos publiques déjà parues', () => {
  const a = mt.apercuAccueil(d('2027-01-01T18:00:00Z'));
  assert.equal(a.videos.length, 3);
  assert.ok(a.videos.every((v) => !v.code.startsWith('PUB-LEC')), 'aucun parcours avant sa date');
  assert.ok(a.videos.every((v) => data.VIDEOS.find((x) => x.code === v.code && x.acces === 'P' && !x.masque)));
  assert.equal(mt.apercuAccueil(d('2027-01-21T12:00:00Z')).videos[0].code, 'PUB-LEC-04', 'la leçon de PC 3e en tête dès sa parution');
  const vue = require('fs').readFileSync(path.join(__dirname, '..', 'views', 'index.ejs'), 'utf8');
  assert.match(vue, /href="\/mediatheque" class="btn btn--amber btn--lg">🎬 Médiathèque/, 'bouton dans le haut de l’accueil');
  assert.match(vue, /<section class="mt-accueil"/, 'bandeau sous le haut de page');
});

test('rubrique « Actualités » en tête, bloc d’offre après la première rubrique pédagogique', async () => {
  assert.equal(data.RUBRIQUES[0].prefixe, 'ANN');
  const h = await rendre('2027-01-01T15:00:00Z');
  const titres = [...h.matchAll(/<h2 class="mt-rub">([^<]+)<\/h2>/g)].map((m) => m[1]);
  assert.equal(titres[0], 'Actualités');
  const offre = h.indexOf('<section class="mt-offre">'), actualites = h.indexOf('>Actualités</h2>'), deuxieme = h.indexOf('>' + titres[1] + '</h2>');
  assert.ok(actualites < deuxieme && deuxieme < offre, 'offre après la première rubrique pédagogique');
});
