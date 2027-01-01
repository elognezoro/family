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

test('catalogue : les vidéos écartées n’y sont pas, l’atelier reste fermé', () => {
  const tous = codes(data.VIDEOS);
  assert.ok(!tous.includes('TUT-TP-03'), 'De la roche au lingot : pas de film complet');
  assert.ok(!tous.includes('ANN-02'), 'Jeux de janvier : pas de fichier');
  assert.equal(data.VIDEOS.find((v) => v.code === 'TUT-PLT-04').acces, 'R');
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

test('pas de lecteur vide, et jamais de fichier pour l’atelier réservé', () => {
  const avec = { ...MEDIAS, 'TUT-PLT-04': { H: 'https://blob.test/atelier.mp4' } };
  const l = mt.visibles(d('2027-02-01T00:00:00Z'), avec);
  assert.ok(!codes(l).includes('CAP-07') && !codes(l).includes('CAP-08'), 'sans fichier : absente');
  const atelier = l.find((v) => v.code === 'TUT-PLT-04');
  assert.deepEqual([atelier.h, atelier.v], ['', ''], 'carte fermée, sans adresse de fichier');
  assert.deepEqual(codes(mt.visibles(d('2027-02-01T00:00:00Z'), {})), ['TUT-PLT-04'], 'stockage vide : aucune vidéo publique');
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

test('vidéo à la une : la leçon de PC 3e dès sa parution, sinon « Le labo dans ta poche »', () => {
  assert.equal(mt.aLaUne(mt.visibles(d('2027-01-01T15:00:00Z'), MEDIAS)).video.code, 'PUB-PLT-01');
  const une = mt.aLaUne(mt.visibles(d('2027-01-21T12:00:00Z'), MEDIAS));
  assert.equal(une.video.code, 'PUB-LEC-04');
  assert.equal(une.image, '/images/mediatheque/une.webp');
});

function rendre(quand) {
  const liste = mt.visibles(d(quand), MEDIAS);
  const lecteur = liste.map((v) => ({ c: v.code, t: v.titre, p: v.texte, y: v.cycle, d: v.discipline, co: v.cours, px: v.prix, a: v.acces, h: v.h, v: v.v, m: v.duree, cta: v.cta || '' }));
  return ejs.renderFile(path.join(__dirname, '..', 'views', 'mediatheque.ejs'), {
    rubriques: mt.rubriques(liste), une: mt.aLaUne(liste), disciplines: mt.disciplines(liste), nombre: liste.length,
    lecteur: JSON.stringify(lecteur).replace(/</g, '\\u003c'), tarifs: data.TARIFS, eschool: data.ESCHOOL, fcfa: mt.fcfa, v: () => 'test',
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
