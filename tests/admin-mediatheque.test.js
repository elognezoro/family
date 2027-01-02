// Statistiques de la médiathèque (/admin/mediatheque) : la route elle-même, sur une base factice (aucun accès
// Neon) — période lue en base avec les bornes du graphique, vues les plus récentes d'abord, table absente et base
// injoignable distinguées, compteurs illisibles signalés, accès réservé aux administrateurs.
// Exécution : npm test
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

let requetes = [], lignes = [], panneVues = null, panneCompteurs = null;
const neutre = new Proxy({}, { get: (t, m) => async () => (m === 'findMany' ? [] : m === 'count' ? 0 : null) });
const base = new Proxy({
  vueVideo: { findMany: async (a) => { requetes.push(a); if (panneVues) throw panneVues; return lignes.slice(); } },
  siteStat: { findMany: async () => { if (panneCompteurs) throw panneCompteurs; return [{ id: 'video:CAP-01', visits: 7 }]; } },
  $transaction: async (fn) => fn(base),
}, { get: (t, k) => t[k] || neutre });
const stub = (mod, exports) => { const f = require.resolve(mod); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
stub('../data/prisma-store', base);
stub('../services/fxrates', { meta: () => ({}), getRate: () => 1, ensureFresh: () => {} });
const mt = require('../services/mediatheque');

const ADMIN = { id: 'adm', name: 'YAO Koffi', role: 'admin', isSuperAdmin: false, permissions: 'loterie' };
let acteur = ADMIN, rendus = [], serveur = null, racine = '';
const erreur = (code, message, meta) => Object.assign(new Error(message), { code, meta });

before(async () => {
  const app = express();
  app.use((req, res, next) => { req.session = { user: acteur }; res.render = (vue, locals) => { rendus.push({ vue, locals }); res.end('rendu'); }; next(); });
  app.use('/admin', require('../routes/admin'));
  await new Promise((ok) => { serveur = app.listen(0, '127.0.0.1', ok); });
  racine = `http://127.0.0.1:${serveur.address().port}`;
});
after(() => serveur && serveur.close());
beforeEach(() => { requetes = []; rendus = []; lignes = []; panneVues = null; panneCompteurs = null; acteur = ADMIN; });
const page = async (q = '') => { const r = await fetch(racine + '/admin/mediatheque' + q, { redirect: 'manual' }); return { r, l: rendus.length ? rendus.at(-1).locals : null }; };

test('admin médiathèque : période lue en base avec les bornes du graphique, vues les plus récentes d’abord', async () => {
  lignes = [{ code: 'CAP-01', creeLe: new Date(), secondes: 30, couvert: 30, duree: 52 }, { code: 'CAP-01', creeLe: new Date(Date.now() - 1000), secondes: 52, couvert: 52, duree: 52 }];
  const { r, l } = await page('?periode=7');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'private, no-store');
  assert.equal(rendus[0].vue, 'admin/mediatheque');
  const q = requetes[0];
  assert.ok(q.where.creeLe.gte instanceof Date);
  assert.equal(q.where.creeLe.gte.getTime(), mt.debutPeriode(new Date(), 7).getTime(), 'minuit (GMT) du premier des 7 jours');
  assert.deepEqual([q.orderBy, q.take], [{ creeLe: 'desc' }, 200000]);
  assert.equal(q.select.couvert, true);
  assert.deepEqual([l.periode, l.jours, l.indisponible, l.compteursIndisponibles, l.tronque], ['7', 7, '', false, false]);
  assert.equal(l.stats.total.vues, 2);
  assert.equal(l.stats.total.compteur, 7);
  assert.equal(l.stats.parJour.length, 7);
  // Depuis le début : aucune borne ; période inconnue : 30 jours
  await page('?periode=tout');
  assert.deepEqual(requetes[1].where, {});
  await page('?periode=12');
  assert.equal(requetes[2].where.creeLe.gte.getTime(), mt.debutPeriode(new Date(), 30).getTime());
  // 200 000 vues lues : la page le dit
  lignes = new Array(200000).fill({ code: 'CAP-01', creeLe: new Date(), secondes: 1, couvert: 1, duree: 52 });
  assert.equal((await page()).l.tronque, true);
});

test('admin médiathèque : table absente, base injoignable et compteurs illisibles distingués', async () => {
  panneVues = erreur('P2021', 'The table `public.VueVideo` does not exist in the current database.', { table: 'public.VueVideo' });
  assert.equal((await page()).l.indisponible, 'table', 'migration n° 22 pas encore faite');
  for (const e of [
    erreur('P1001', "Can't reach database server"),
    erreur('P1003', 'Database `familyx` does not exist on the database server'),
    erreur('P2022', 'The column `VueVideo.couvert` does not exist in the current database.'),
    erreur('P2021', 'The table `public.AutreTable` does not exist in the current database.', { table: 'public.AutreTable' }),
    new Error('délai dépassé'),
  ]) {
    panneVues = e;
    assert.equal((await page()).l.indisponible, 'base', e.message);
  }
  panneVues = null; panneCompteurs = new Error('P1001');
  const { l } = await page();
  assert.deepEqual([l.compteursIndisponibles, l.stats.total.compteur], [true, 0]);
});

test('admin médiathèque : réservée aux administrateurs ayant la permission des contenus', async () => {
  acteur = { id: 'par', role: 'parent', permissions: '' };
  let { r } = await page();
  assert.equal(r.status, 302);
  acteur = { id: 'adm2', role: 'admin', isSuperAdmin: false, permissions: 'users' };
  ({ r } = await page());
  assert.equal(r.status, 302);
  assert.equal(rendus.length, 0);
  assert.equal(requetes.length, 0, 'aucune lecture des vues');
});
