// Médiathèque : adresses de partage vérifiées par de vraies requêtes HTTP, sur une base et un
// stockage factices (aucun accès Neon ni Vercel Blob, aucune vue comptée).
// Exécution : npm test
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

// ─── Base et stockage factices ───
let lecturesBase = 0, lecturesStockage = 0, stockageEnPanne = false;
const stub = (mod, exports) => {
  const f = require.resolve(mod);
  require.cache[f] = { id: f, filename: f, loaded: true, exports };
};
stub('../data/prisma-store', {
  siteStat: { findMany: async () => { lecturesBase++; return [{ id: 'video:CAP-01', visits: 7 }]; } },
});
stub('../services/fxrates', { meta: () => ({}), getRate: () => 1, ensureFresh: () => {} });
const data = require('../data/mediatheque');
// Fiche d'essai qui ne paraîtra jamais pendant la durée de vie de ces tests
data.VIDEOS.push({ code: 'CAP-98', titre: 'Essai futur', texte: 'x', cycle: '2', discipline: 'Physique-Chimie', cours: '', prix: 0, acces: 'P', duree: '1:00', publieLe: '2099-01-01T12:00:00Z' });
stub('@vercel/blob', {
  list: async () => {
    lecturesStockage++;
    if (stockageEnPanne) throw new Error('panne simulée');
    return {
      hasMore: false,
      blobs: data.VIDEOS.map((v) => ({ pathname: `eduweb/mediatheque/${v.code}_H-x.mp4`, url: `https://blob.test/${v.code}_H-x.mp4`, uploadedAt: '2027-01-01T00:00:00Z' })),
    };
  },
});
const mt = require('../services/mediatheque');

let serveur, racine;
before(async () => {
  const app = express();
  app.set('view engine', 'ejs');
  app.set('views', require('path').join(__dirname, '..', 'views'));
  // Rendu de la page complète remplacé par ses données (le gabarit est testé dans mediatheque.test.js) ;
  // la page d'aperçu des robots, sans mise en page, est rendue pour de vrai
  app.use((req, res, next) => {
    const vrai = res.render.bind(res);
    res.render = (vue, l) => vue === 'mediatheque-apercu' ? vrai(vue, l) : res.json({ vue, title: l.title, rubActive: l.rubActive, videoActive: l.videoActive, indisponible: l.indisponible, partage: l.partage, nombre: l.nombre, base: l.baseLiens });
    next();
  });
  app.use('/mediatheque/vignette', require('../routes/mediatheque-vignette'));
  app.use('/mediatheque', require('../routes/mediatheque'));
  app.use((req, res) => res.status(404).send('introuvable'));
  await new Promise((ok) => { serveur = app.listen(0, '127.0.0.1', ok); });
  racine = `http://127.0.0.1:${serveur.address().port}`;
});
after(() => serveur && serveur.close());
beforeEach(() => { stockageEnPanne = false; mt.viderCache(); });

const get = (chemin, ua) => fetch(racine + chemin, { redirect: 'manual', headers: ua ? { 'user-agent': ua } : {} });

test('adresse de vidéo : 200, vidéo ouverte, aperçu du lien avec vignette JPEG', async () => {
  const r = await get('/mediatheque/video/cap-01-le-pendule-elastique');
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.videoActive, 'CAP-01');
  assert.equal(j.title, 'Le pendule élastique — Médiathèque EduWeb');
  assert.equal(j.partage.url, j.base + '/mediatheque/video/cap-01-le-pendule-elastique');
  assert.match(j.partage.image, /\/mediatheque\/vignette\/CAP-01\.v\d+\.jpg$/);
});

test('adresse de rubrique : 200, rubrique choisie ; casse corrigée en 301', async () => {
  const r = await get('/mediatheque/capsules');
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.rubActive, 'CAP');
  assert.equal(j.partage.url, j.base + '/mediatheque/capsules');
  const c = await get('/mediatheque/Capsules');
  assert.equal(c.status, 301);
  assert.equal(c.headers.get('location'), '/mediatheque/capsules');
});

test('ancienne adresse de vidéo : 301 vers la nouvelle, gardée une heure seulement', async () => {
  const r = await get('/mediatheque/video/cap-01');
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('location'), '/mediatheque/video/cap-01-le-pendule-elastique');
  assert.equal(r.headers.get('cache-control'), 'public, max-age=3600');
  const accent = await get('/mediatheque/video/cap-01-le-pendule-%C3%A9lastique');
  assert.equal(accent.status, 301);
});

test('vidéo pas encore parue ou inconnue : 302 vers la médiathèque, sans lire la base ni le stockage', async () => {
  const avant = lecturesBase;
  for (const chemin of ['/mediatheque/video/cap-98-essai-futur', '/mediatheque/video/nimporte']) {
    const r = await get(chemin);
    assert.equal(r.status, 302, chemin);
    assert.equal(r.headers.get('location'), '/mediatheque');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.doesNotMatch(await r.text(), /Essai futur/);
  }
  assert.equal(lecturesBase, avant, 'aucune lecture de la base');
});

test('adresses inconnues ou mal encodées : 404 (jamais 500), sans lire la base', async () => {
  const avant = lecturesBase;
  for (const chemin of ['/mediatheque/inconnue', '/mediatheque/vue', '/mediatheque/100%', '/mediatheque/video/%E0', '/mediatheque/vignette/%E0.jpg', '/mediatheque/vignette/ZZZ-99.jpg']) {
    assert.equal((await get(chemin)).status, 404, chemin);
  }
  assert.equal(lecturesBase, avant);
});

test('vignette JPEG : adresse versionnée gardée longtemps ; ancienne adresse encore servie', async () => {
  const v = await get('/mediatheque/vignette/CAP-01.v1.jpg');
  assert.equal(v.status, 200);
  assert.equal(v.headers.get('content-type'), 'image/jpeg');
  assert.equal(v.headers.get('cache-control'), 'public, max-age=2592000, s-maxage=31536000, immutable');
  const r = await get('/mediatheque/vignette/CAP-01.jpg?v=1');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/jpeg');
  assert.equal(r.headers.get('cache-control'), 'public, max-age=86400, s-maxage=604800');
  assert.equal(r.headers.get('set-cookie'), null);
  const octets = Buffer.from(await r.arrayBuffer());
  assert.ok(octets[0] === 0xff && octets[1] === 0xd8);
});

test('panne du stockage : l’adresse partagée est gardée (503, « momentanément indisponible »)', async () => {
  stockageEnPanne = true;
  const v = await get('/mediatheque/video/cap-01-le-pendule-elastique');
  assert.equal(v.status, 503);
  assert.equal(v.headers.get('cache-control'), 'no-store');
  const jv = await v.json();
  assert.equal(jv.indisponible, 'video');
  mt.viderCache();
  const r = await get('/mediatheque/capsules');
  assert.equal(r.status, 503);
  assert.equal((await r.json()).indisponible, 'rubrique');
  mt.viderCache();
  assert.equal((await get('/mediatheque/video/cap-98-essai-futur')).status, 302, 'même en panne : rien d’une vidéo non parue');
});

const ROBOTS = {
  WhatsApp: 'WhatsApp/2.24.1.6 A',
  Facebook: 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  Telegram: 'TelegramBot (like TwitterBot)',
};
test('robots d’aperçu : balises tout de suite, sans lire la base ni le stockage, jamais gardées par le CDN', async () => {
  for (const [nom, ua] of Object.entries(ROBOTS)) {
    const avant = [lecturesBase, lecturesStockage];
    const r = await get('/mediatheque/video/cap-01-le-pendule-elastique', ua);
    assert.equal(r.status, 200, nom);
    assert.equal(r.headers.get('cache-control'), 'private, no-cache', nom);
    const h = await r.text();
    assert.match(h, /<meta property="og:image" content="[^"]+\/mediatheque\/vignette\/CAP-01\.v\d+\.jpg">/, nom);
    assert.match(h, /<meta property="og:title" content="Le pendule élastique — Médiathèque EduWeb">/, nom);
    assert.deepEqual([lecturesBase, lecturesStockage], avant, nom + ' : ni base ni stockage');
  }
  const rub = await get('/mediatheque/capsules', ROBOTS.WhatsApp);
  assert.match(await rub.text(), /og:url" content="[^"]+\/mediatheque\/capsules"/);
  const accueil = await get('/mediatheque', ROBOTS.Facebook);
  assert.match(await accueil.text(), /og:image" content="[^"]+\/mediatheque\/vignette\/[A-Z-]+\d{2}\.v\d+\.jpg"/);
  const futur = await get('/mediatheque/video/cap-98-essai-futur', ROBOTS.WhatsApp);
  assert.equal(futur.status, 302, 'rien d’une vidéo non parue, même pour un robot');
  assert.equal((await get('/mediatheque/inconnue', ROBOTS.WhatsApp)).status, 404);
  // Visiteur : la vraie page
  const j = await (await get('/mediatheque/video/cap-01-le-pendule-elastique', 'Mozilla/5.0 (Linux; Android 14) Chrome/126')).json();
  assert.equal(j.videoActive, 'CAP-01');
});

test('vidéo momentanément sans fichier : la page garde l’aperçu du lien (vignette)', async () => {
  stockageEnPanne = true;
  const j = await (await get('/mediatheque/video/cap-01-le-pendule-elastique')).json();
  assert.equal(j.indisponible, 'video');
  assert.match(j.partage.image, /CAP-01\.v\d+\.jpg$/);
});
