// Protection des contenus (demande de l'utilisateur, 2 janvier 2027) : droits réservés affichés et signalés
// aux robots, sans gêner les aperçus de liens partagés ni les moteurs de recherche.
// Exécution : npm test
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ejs = require('ejs');
const express = require('express');
const i18n = require('../config/i18n');

const racine = path.join(__dirname, '..');
const lire = (f) => fs.readFileSync(path.join(racine, f), 'utf8').replace(/\r\n/g, '\n');
const MENTION = 'Tous droits réservés. Reproduction, diffusion et adaptation interdites sans autorisation écrite d’EduWeb.';

let serveur, base;
before(async () => {
  const app = express();
  app.use(require('../routes/protection-contenus'));
  app.use(express.static(path.join(racine, 'public')));
  app.get('/page', (req, res) => res.send('ok'));
  await new Promise((ok) => { serveur = app.listen(0, '127.0.0.1', ok); });
  base = 'http://127.0.0.1:' + serveur.address().port;
});
after(() => new Promise((ok) => serveur.close(ok)));

test('robots.txt : collecte refusée aux robots d’apprentissage, aperçus et moteurs de recherche laissés libres', async () => {
  const r = await fetch(base + '/robots.txt');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('tdm-reservation'), '1', 'fichier statique : droits réservés aussi');
  const txt = await r.text();
  const groupes = txt.split(/\n\s*\n/).filter((g) => /User-agent:/i.test(g));
  const refuses = groupes.filter((g) => /^Disallow: \/\s*$/m.test(g)).flatMap((g) => [...g.matchAll(/^User-agent: (.+)$/gm)].map((m) => m[1].trim()));
  for (const robot of ['GPTBot', 'ClaudeBot', 'Google-Extended', 'CCBot', 'PerplexityBot', 'Bytespider', 'Meta-ExternalAgent', 'Applebot-Extended']) {
    assert.ok(refuses.includes(robot), robot + ' refusé');
  }
  // Aperçus des liens partagés (WhatsApp, Facebook, X, Telegram…) et moteurs de recherche : jamais bloqués
  for (const robot of ['*', 'facebookexternalhit', 'WhatsApp', 'Twitterbot', 'TelegramBot', 'Googlebot', 'Bingbot', 'LinkedInBot']) {
    assert.ok(!refuses.some((x) => x.toLowerCase() === robot.toLowerCase()), robot + ' non bloqué');
  }
  assert.match(txt, /^User-agent: \*\nAllow: \/$/m);
  assert.doesNotMatch(txt, /\bIA\b|intelligence artificielle/i, 'aucune piste donnée aux copistes');
});

test('TDMRep : en-tête sur chaque réponse et /.well-known/tdmrep.json', async () => {
  const p = await fetch(base + '/page');
  assert.equal(p.headers.get('tdm-reservation'), '1');
  const r = await fetch(base + '/.well-known/tdmrep.json');
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), [{ location: '/*', 'tdm-reservation': 1 }]);
  assert.match(r.headers.get('cache-control'), /public/);
  assert.match(lire('server.js'), /app\.use\(require\('\.\/routes\/protection-contenus'\)\);\n+\/\/ ─── Statique ───\napp\.use\(express\.static/, 'monté avant les fichiers statiques');
});

test('mention de protection au pied de chaque page, balises de réserve dans l’en-tête', async () => {
  assert.equal(i18n.t('fr', 'footer.rights'), MENTION, 'texte validé par l’utilisateur (protection-contenus)');
  assert.equal(i18n.t('wo', 'footer.rights'), MENTION, 'autres langues : le français fait foi');
  const pied = await ejs.renderFile(path.join(racine, 'views', 'partials', 'footer.ejs'), {
    t: (k) => i18n.t('fr', k), icon: () => '', APP: { contact: { email: 'a@b.c', whatsapp: '1', phone: '1', ville: 'Abidjan' } },
  });
  assert.ok(pied.includes('<p class="site-footer__droits">' + ejs.escapeXML(MENTION) + '</p>'));
  const gabarit = lire('views/layouts/main.ejs');
  assert.match(gabarit, /<meta name="tdm-reservation" content="1">/);
  assert.match(gabarit, /<meta name="robots" content="noai, noimageai">/);
});

test('médiathèque : ni menu « Enregistrer », ni glisser-déposer des images et des vidéos, pas de téléchargement', () => {
  const js = lire('public/js/mediatheque.js');
  assert.match(js, /\['contextmenu', 'dragstart'\]\.forEach\(function \(type\) \{\n\s+document\.querySelector\('\.mediatheque'\)\.addEventListener\(type, function \(e\) \{ if \(e\.target\.closest\('img, video'\)\) e\.preventDefault\(\); \}\);/);
  assert.match(lire('public/css/style.css'), /\.mediatheque img, \.mediatheque video \{ -webkit-user-drag: none; user-select: none; -webkit-touch-callout: none; \}/);
  assert.match(lire('views/mediatheque.ejs'), /<video id="mtVideo"[^>]*controlslist="nodownload noremoteplayback" disablepictureinpicture>/);
});
