// Médiathèque : adresses de partage vérifiées par de vraies requêtes HTTP, sur une base et un
// stockage factices (aucun accès Neon ni Vercel Blob, aucune vue comptée).
// Exécution : npm test
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

// ─── Base et stockage factices ───
let lecturesBase = 0, lecturesStockage = 0, stockageEnPanne = false, stockageLent = false;
const stub = (mod, exports) => {
  const f = require.resolve(mod);
  require.cache[f] = { id: f, filename: f, loaded: true, exports };
};
const vuesComptees = [], vuesCreees = [], durees = [];
let tableVuesAbsente = false;
stub('../data/prisma-store', {
  siteStat: {
    findMany: async () => { lecturesBase++; return [{ id: 'video:CAP-01', visits: 7 }]; },
    upsert: async ({ where }) => { vuesComptees.push(where.id); return {}; },
  },
  user: { findUnique: async ({ where }) => { if (where.id === 'compte-panne') throw new Error('P2024 délai du pool'); return where.id === 'compte-femme' ? { gender: 'Femme', role: 'parent' } : null; } },
  vueVideo: {
    create: async ({ data: d }) => { if (tableVuesAbsente) throw new Error('table absente'); vuesCreees.push(d); return { id: 'ckvue00000000000' + vuesCreees.length }; },
    findUnique: async () => ({ duree: 52, creeLe: new Date(), secondes: 0, couvert: 0 }),
    updateMany: async (a) => { durees.push(a); return { count: 1 }; },
  },
});
stub('../services/fxrates', { meta: () => ({}), getRate: () => 1, ensureFresh: () => {} });
const data = require('../data/mediatheque');
// Fiche d'essai qui ne paraîtra jamais pendant la durée de vie de ces tests
data.VIDEOS.push({ code: 'CAP-98', titre: 'Essai futur', texte: 'x', cycle: '2', discipline: 'Physique-Chimie', cours: '', prix: 0, acces: 'P', duree: '1:00', publieLe: '2099-01-01T12:00:00Z' });
stub('@vercel/blob', {
  list: async () => {
    lecturesStockage++;
    if (stockageLent) await new Promise((ok) => setTimeout(ok, 3000).unref());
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
  app.set('trust proxy', 1);
  app.use(express.urlencoded({ extended: true }));
  // Session d'essai (compte connecté) : en-tête propre aux tests, à la place de cookie-session
  app.use((req, res, next) => { const c = req.get('x-essai-compte'); if (c) req.session = { user: { id: c } }; next(); });
  app.use('/mediatheque/vignette', require('../routes/mediatheque-vignette'));
  app.use('/mediatheque', require('../routes/mediatheque'));
  app.use((req, res) => res.status(404).send('introuvable'));
  await new Promise((ok) => { serveur = app.listen(0, '127.0.0.1', ok); });
  racine = `http://127.0.0.1:${serveur.address().port}`;
});
after(() => serveur && serveur.close());
beforeEach(() => { stockageEnPanne = false; stockageLent = false; mt.viderCache(); });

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

test('vignette JPEG : adresse de la version actuelle gardée longtemps ; autres adresses encore servies', async () => {
  const v = await get('/mediatheque/vignette/CAP-01.v1.jpg');
  assert.equal(v.status, 200);
  assert.equal(v.headers.get('content-type'), 'image/jpeg');
  assert.equal(v.headers.get('cache-control'), 'public, max-age=2592000, s-maxage=31536000, immutable');
  const tt = await get('/mediatheque/vignette/TUT-TP-06.v3.jpg');
  assert.equal(tt.headers.get('cache-control'), 'public, max-age=2592000, s-maxage=31536000, immutable', 'vignetteV: 3');
  for (const autre of ['/mediatheque/vignette/TUT-TP-06.v2.jpg', '/mediatheque/vignette/CAP-01.v99.jpg']) {
    const a = await get(autre);
    assert.equal(a.status, 200, autre);
    assert.equal(a.headers.get('cache-control'), 'public, max-age=86400, s-maxage=604800', autre + ' : pas gardée un an');
  }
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
  'WhatsApp iOS': 'WhatsApp/2.23.20.79 i',
  Signal: 'WhatsApp/2',
  Facebook: 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  iMessage: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0',
  Telegram: 'TelegramBot (like TwitterBot)',
  X: 'Twitterbot/1.0',
  LinkedIn: 'LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)',
  Slack: 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
  Discord: 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
  Teams: 'Mozilla/5.0 (Windows NT 6.1; WOW64) SkypeUriPreview Preview/0.5 skype-url-preview@microsoft.com',
  Pinterest: 'Pinterest/0.2 (+https://www.pinterest.com/bot.html)',
  Snapchat: 'Snap URL Preview Service; bot; snapchat; https://developers.snap.com/robots',
  Bluesky: 'Mozilla/5.0 (compatible; Bluesky Cardyb/1.1; +mailto:support@bsky.app)',
  'Mastodon 4.2': 'http.rb/5.1.1 (Mastodon/4.2.1; +https://mastodon.social/)',
  'Mastodon 4.3': 'Mastodon/4.3.8 (http.rb/5.2.0; +https://mastodon.social/)',
  'Google Messages': 'GoogleMessages',
  'Google Web Preview': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko; Google Web Preview) Chrome/126.0.0.0 Safari/537.36',
  'Teams/Outlook': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko; compatible; MicrosoftPreview/2.0; +https://aka.ms/MicrosoftPreview) Chrome/126.0.0.0 Safari/537.36',
};
// Navigateurs intégrés aux applications : de vrais visiteurs, qui doivent recevoir la vraie page
const NAVIGATEURS = {
  'Chrome Android': 'Mozilla/5.0 (Linux; Android 14; SM-A155F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  'Snapchat iOS': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Snapchat/13.10.0.38 (like Safari/8618.2.12.10.5, panda)',
  'Snapchat Android': 'Mozilla/5.0 (Linux; Android 13; SM-A135F Build/TP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0 Mobile Safari/537.36 Snapchat/12.85.0.40 (SM-A135F; Android 13#A135FXXS5CXD1#33; gzip; )',
  'Pinterest iOS': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [Pinterest/iOS]',
  'Pinterest Android': 'Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/UQ1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0 Mobile Safari/537.36 [Pinterest/Android]',
  'Facebook Android': 'Mozilla/5.0 (Linux; Android 14; SM-A546B Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/470.0.0.43.109;]',
  'Instagram iOS': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 337.0.3.23.54 (iPhone14,5; iOS 17_5; fr_FR; fr; scale=3.00; 1170x2532; 618023787)',
  'LinkedIn iOS': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [LinkedInApp]/9.29.8',
  'TikTok Android': 'Mozilla/5.0 (Linux; Android 14; Infinix X6833B Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0 Mobile Safari/537.36 trill_350003 BytedanceWebview/d8a21c6',
};
test('navigateurs intégrés (Snapchat, Pinterest, Facebook, Instagram…) : la vraie page, avec le lecteur', async () => {
  for (const [nom, ua] of Object.entries(NAVIGATEURS)) {
    const r = await get('/mediatheque/video/cap-01-le-pendule-elastique', ua);
    assert.equal(r.status, 200, nom);
    assert.equal((await r.json()).videoActive, 'CAP-01', nom + ' : vraie page');
  }
  // « ?lecteur » (lien « Regarder » de la page d'aperçu) : la vraie page, même pour un robot
  const j = await (await get('/mediatheque/video/cap-01-le-pendule-elastique?lecteur', ROBOTS.WhatsApp)).json();
  assert.equal(j.videoActive, 'CAP-01');
});

test('rubrique dont les cartes visibles sont réservées : même réponse au robot qu’au visiteur', async () => {
  data.VIDEOS.push({ code: 'PUB-PLT-98', titre: 'Essai réservé', texte: '', cycle: '', discipline: 'EduWeb', cours: '', prix: 0, acces: 'R', duree: '' });
  try {
    const visiteur = await get('/mediatheque/eduweb-en-bref', NAVIGATEURS['Chrome Android']);
    assert.equal(visiteur.status, 200);
    const robot = await get('/mediatheque/eduweb-en-bref', ROBOTS.WhatsApp);
    assert.equal(robot.status, 200);
    assert.match(await robot.text(), /og:url" content="[^"]+\/mediatheque\/eduweb-en-bref"/);
    assert.equal((await get('/mediatheque/Eduweb-en-bref', ROBOTS.WhatsApp)).status, 301);
  } finally { data.VIDEOS.pop(); }
});
test('robots d’aperçu : balises tout de suite, sans lire la base ni attendre le stockage, jamais gardées par le CDN', async () => {
  stockageLent = true; // liste du stockage de 3 s : jamais attendue pour un robot
  for (const [nom, ua] of Object.entries(ROBOTS)) {
    const avant = lecturesBase, t = Date.now();
    const r = await get('/mediatheque/video/cap-01-le-pendule-elastique', ua);
    assert.equal(r.status, 200, nom);
    assert.equal(r.headers.get('cache-control'), 'private, no-cache', nom);
    const h = await r.text();
    assert.match(h, /<meta property="og:image" content="[^"]+\/mediatheque\/vignette\/CAP-01\.v\d+\.jpg">/, nom);
    assert.match(h, /<meta property="og:title" content="Le pendule élastique — Médiathèque EduWeb">/, nom);
    assert.equal(lecturesBase, avant, nom + ' : pas de lecture de la base');
    assert.ok(Date.now() - t < 1000, nom + ' : réponse sans attendre le stockage');
  }
  const rub = await get('/mediatheque/capsules', ROBOTS.WhatsApp);
  assert.match(await rub.text(), /og:url" content="[^"]+\/mediatheque\/capsules"/);
  const accueil = await get('/mediatheque', ROBOTS.Facebook);
  assert.match(await accueil.text(), /og:image" content="[^"]+\/mediatheque\/vignette\/[A-Z-]+\d{2}\.v\d+\.jpg"/);
  const futur = await get('/mediatheque/video/cap-98-essai-futur', ROBOTS.WhatsApp);
  assert.equal(futur.status, 302, 'rien d’une vidéo non parue, même pour un robot');
  assert.equal((await get('/mediatheque/inconnue', ROBOTS.WhatsApp)).status, 404);
  stockageLent = false; mt.viderCache();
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

test('robot : l’aperçu d’une rubrique montre les vidéos de la page (liste du stockage déjà en mémoire)', async () => {
  // Liste en mémoire où CAP-01 n'a pas de fichier (envoi en cours) : la page ne la montre pas, l'aperçu non plus
  const complete = data.VIDEOS.map((v) => ({ pathname: `eduweb/mediatheque/${v.code}_H-x.mp4`, url: `https://blob.test/${v.code}_H-x.mp4`, uploadedAt: '2027-01-01T00:00:00Z' }));
  const blob = require('@vercel/blob'), listeReelle = blob.list;
  blob.list = async () => ({ hasMore: false, blobs: complete.filter((b) => !b.pathname.includes('CAP-01_')) });
  try {
    mt.viderCache();
    await mt.medias();
    const visiteur = await (await get('/mediatheque/capsules', NAVIGATEURS['Chrome Android'])).json();
    const h = await (await get('/mediatheque/capsules', ROBOTS.WhatsApp)).text();
    assert.equal(h.match(/og:description" content="([^"]+)"/)[1], visiteur.partage.description, 'même description que la page');
    assert.doesNotMatch(h, /CAP-01|pendule/i);
    // Sa propre adresse : gardée, avec sa vignette (vidéo parue, fichier momentanément absent)
    const v = await (await get('/mediatheque/video/cap-01-le-pendule-elastique', ROBOTS.WhatsApp)).text();
    assert.match(v, /og:image" content="[^"]+\/mediatheque\/vignette\/CAP-01\.v1\.jpg"/);
  } finally { blob.list = listeReelle; mt.viderCache(); }
});

test('ancienne adresse de la rubrique des leçons (« lecons-filmees ») : 301 vers « visite-une-lecon-complete »', async () => {
  for (const ua of [undefined, ROBOTS.WhatsApp]) {
    const r = await get('/mediatheque/lecons-filmees', ua);
    assert.equal(r.status, 301, ua || 'visiteur');
    assert.equal(r.headers.get('location'), '/mediatheque/visite-une-lecon-complete');
  }
  const j = await (await get('/mediatheque/visite-une-lecon-complete')).json();
  assert.equal(j.rubActive, 'PUB-LEC');
  assert.equal(j.title, 'Visite une leçon complète — Médiathèque EduWeb');
  const h = await (await get('/mediatheque/video/pub-lec-05-im-restaurant', ROBOTS.Facebook)).text();
  assert.match(h, /og:image" content="[^"]+\/mediatheque\/vignette\/PUB-LEC-05\.v1\.jpg"/, 'visite de leçon : aperçu avec vignette');
});

test('POST /mediatheque/vue : 204 quand la vue est comptée (instance qui démarre comprise), 202 sinon, sans attendre le stockage', async () => {
  const poster = (corps, ip) => fetch(racine + '/mediatheque/vue', { method: 'POST', body: new URLSearchParams(corps), headers: { 'x-forwarded-for': ip } });
  const avant = lecturesStockage;
  tableVuesAbsente = true; // avant la migration n° 22 : vue comptée sans détail (204)
  assert.equal((await poster({ code: 'CAP-01', n: 'eleve0001' }, '41.202.1.1')).status, 204, 'instance neuve : comptée');
  assert.equal((await poster({ code: 'CAP-01', n: 'eleve0001' }, '41.202.1.1')).status, 202, 'même navigateur, aussitôt après');
  assert.equal((await poster({ code: 'CAP-01', n: 'eleve0002' }, '41.202.1.1')).status, 204, 'autre élève, même adresse');
  assert.equal((await poster({ code: 'CAP-98' }, '41.202.1.1')).status, 202, 'vidéo pas encore parue');
  assert.equal((await poster({ code: 'site' }, '41.202.1.1')).status, 202, 'code inconnu');
  assert.deepEqual(vuesComptees, ['video:CAP-01', 'video:CAP-01']);
  assert.equal(lecturesStockage, avant, 'le stockage n’est pas consulté');
  tableVuesAbsente = false;
});

test('POST /mediatheque/vue : 204, vue détaillée sous l’identifiant choisi par la page (pays, appareil, format, arrivée, genre du compte connecté)', async () => {
  const poster = (chemin, corps, h = {}) => fetch(racine + chemin, { method: 'POST', body: new URLSearchParams(corps), headers: { 'x-forwarded-for': '41.202.9.9', ...h } });
  vuesCreees.length = 0; durees.length = 0;
  const V = 'v' + 'a1b2c3d4e5'.repeat(2) + 'f6g7';
  const r = await poster('/mediatheque/vue', { code: 'CAP-02', n: 'eleve0101', f: 'V', s: 'lien', v: V }, { 'x-vercel-ip-country': 'CI', 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile' });
  assert.equal(r.status, 204, '204 comme avant : les pages ouvertes avant la mise en ligne comptent toujours la vue');
  const { creeLe, ...v } = vuesCreees[0];
  assert.ok(creeLe instanceof Date);
  assert.deepEqual(v, { id: V, code: 'CAP-02', duree: enSecondes('CAP-02'), pays: 'CI', appareil: 'telephone', format: 'V', source: 'lien', genre: null, role: null });
  assert.ok(!JSON.stringify(vuesCreees[0]).includes('eleve0101') && !JSON.stringify(vuesCreees[0]).includes('41.202'), 'ni identifiant du navigateur ni adresse IP');
  // Compte connecté : genre et rôle tirés de son profil ; iPad (se présente comme un Mac) : tablette
  const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
  assert.equal((await poster('/mediatheque/vue', { code: 'CAP-02', n: 'eleve0102', a: 'tablette', v: 'pas-un-identifiant' }, { 'x-essai-compte': 'compte-femme', 'user-agent': ipad })).status, 204);
  assert.deepEqual([vuesCreees[1].genre, vuesCreees[1].role, vuesCreees[1].appareil], ['Femme', 'parent', 'tablette']);
  assert.equal('id' in vuesCreees[1], false, 'identifiant mal formé (ou page plus ancienne) : identifiant donné par la base');
  assert.equal((await poster('/mediatheque/vue', { code: 'CAP-02', n: 'eleve0102' }, { 'x-essai-compte': 'compte-femme' })).status, 202, 'même navigateur, aussitôt après');
  assert.equal(vuesCreees.length, 2);
  // Profil illisible après le compteur : vue comptée et enregistrée sans genre (jamais une erreur, sinon la page la recompterait)
  assert.equal((await poster('/mediatheque/vue', { code: 'CAP-05', n: 'eleve0104' }, { 'x-essai-compte': 'compte-panne' })).status, 204);
  assert.deepEqual([vuesCreees.at(-1).code, vuesCreees.at(-1).genre, vuesCreees.at(-1).role], ['CAP-05', null, null]);
  vuesCreees.pop();
  tableVuesAbsente = true;
  assert.equal((await poster('/mediatheque/vue', { code: 'CAP-04', n: 'eleve0103' })).status, 204, 'table absente : vue comptée sans détail');
  tableVuesAbsente = false;
  // Temps regardé et part vue
  const du = await poster('/mediatheque/vue/duree', { id: V, s: '40', p: '35' });
  assert.equal(du.status, 204);
  assert.deepEqual(durees.at(-1), { where: { id: V, secondes: 0, couvert: 0 }, data: { secondes: 40, couvert: 35 } });
  assert.equal((await poster('/mediatheque/vue/duree', { id: 'x', s: '40' })).status, 204, 'identifiant invalide : ignoré sans erreur');
  assert.equal(durees.length, 1);
});
const enSecondes = (code) => require('../services/mediatheque').enSecondes(data.VIDEOS.find((x) => x.code === code).duree);
