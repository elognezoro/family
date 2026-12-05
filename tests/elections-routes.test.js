// Élection AIDUS sans pièce d'identité : règles des routes, sur une base factice (aucun accès Neon,
// aucun e-mail envoyé). En ligne, le code n'est envoyé qu'à une adresse de la liste électorale ;
// au bureau de vote, l'adresse est facultative mais jamais celle d'un autre électeur ; le Comité
// complète la liste hors du vote seulement, et chaque import est journalisé sans les adresses.
// Exécution : npm test
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const Keygrip = require('keygrip');

process.env.SESSION_SECRET = 'secret-des-tests-elections';
const CLE_TERMINAL = 'cle-du-terminal-de-test-0123456789';

// ─── Base factice ───
let S, electeurs, emargements, attentes, journal, envois;
const SCRUTIN = 'aidus-2026';
const CANDIDATS = [{ id: 'c1', scrutinId: SCRUTIN, nom: 'BROU BOKA' }];
const base = {
  scrutin: { findUnique: async () => ({ ...S }), updateMany: async () => ({ count: 0 }) },
  electeur: {
    findMany: async () => electeurs.map((e) => ({ ...e })),
    findUnique: async ({ where }) => { const e = electeurs.find((x) => x.id === where.id); return e ? { ...e } : null; },
    update: async ({ where, data }) => Object.assign(electeurs.find((x) => x.id === where.id), data),
    updateMany: async () => ({ count: 1 }), // plafond d'envois de codes non atteint
  },
  emargement: {
    findUnique: async ({ where }) => {
      if (where.scrutinId_electeurId) return emargements.find((m) => m.electeurId === where.scrutinId_electeurId.electeurId) || null;
      if (where.scrutinId_email) return emargements.find((m) => m.email === where.scrutinId_email.email) || null;
      return null;
    },
    count: async () => emargements.length,
  },
  voteEnAttente: {
    findMany: async () => [],
    deleteMany: async () => ({ count: 0 }),
    create: async ({ data }) => { attentes.push(data); return data; },
  },
  scrutinCandidat: { findFirst: async ({ where }) => CANDIDATS.find((c) => c.id === where.id) || null },
  journalElection: {
    findFirst: async () => null,
    create: async ({ data }) => { journal.push(data); return data; },
  },
  $queryRaw: async () => [],
  $transaction: async (x) => (Array.isArray(x) ? Promise.all(x) : x(base)),
};
const stub = (mod, exports) => {
  const f = require.resolve(mod);
  require.cache[f] = { id: f, filename: f, loaded: true, exports };
};
stub('../data/prisma-store', base);
stub('../services/fxrates', { meta: () => ({}), getRate: () => 1, ensureFresh: () => {} });
stub('../services/storage', {});
stub('../services/email', new Proxy({}, {
  get: (t, nom) => (nom === 'sendCodeVote'
    ? async (to, opts) => { envois.push({ to, ...opts }); return true; }
    : async () => true),
}));
const el = require('../services/elections');

// ─── Application de test : session en mémoire, électeur en ligne ou terminal du bureau ───
let session = {}, acteur = null, terminal = false;
let serveur = null, racine = '';
before(async () => {
  const app = express();
  app.use(express.urlencoded({ extended: true }));
  app.use((req, res, next) => { req.session = session; if (acteur) session.user = acteur; next(); });
  app.use('/elections', require('../routes/elections'));
  app.use('/admin/elections', require('../routes/admin-elections'));
  await new Promise((ok) => { serveur = app.listen(0, '127.0.0.1', ok); });
  racine = `http://127.0.0.1:${serveur.address().port}`;
});
after(() => serveur && serveur.close());

const H = 3600 * 1000;
function scrutin(ph) {
  const t = Date.now();
  const debut = ph === 'ouvert' ? new Date(t - H) : new Date(t + 24 * H);
  return {
    id: SCRUTIN, titre: 'Élection du Président de l’AIDUS', sousTitre: null, debut, fin: new Date(debut.getTime() + 7 * H),
    // phase « test » : fin des tests dans le futur ; sinon, réinitialisation déjà faite
    reinitialiserA: ph === 'test' ? new Date(t + 12 * H) : new Date(t - 48 * H),
    reinitialiseLe: ph === 'test' ? null : new Date(t - 48 * H),
    resultatsPublies: false, terminalCle: CLE_TERMINAL,
  };
}
beforeEach(() => {
  S = scrutin('ouvert');
  electeurs = [
    { id: 'e1', scrutinId: SCRUTIN, civilite: 'M.', nom: 'ASSA', prenom: 'Achy Mathieu', anneeEntree: 1990, anneeDiplome: 1992, arriveeEn: null, emails: 'mathieu.assa@exemple.ci', envoisCode: 0 },
    { id: 'e2', scrutinId: SCRUTIN, civilite: 'Mme', nom: 'KOUAMÉ', prenom: 'Aya', anneeEntree: 2015, anneeDiplome: 2017, arriveeEn: null, emails: null, envoisCode: 0 },
    { id: 'e3', scrutinId: SCRUTIN, civilite: 'M.', nom: 'DIALLO', prenom: 'Fatou', anneeEntree: 2019, anneeDiplome: 2021, arriveeEn: null, emails: '', envoisCode: 0 },
  ];
  emargements = []; attentes = []; journal = []; envois = [];
  session = {}; acteur = null; terminal = false;
});

const cookieTerminal = () => {
  const sig = new Keygrip([process.env.SESSION_SECRET]).sign(`eduweb_bureau_vote=${CLE_TERMINAL}`);
  return `eduweb_bureau_vote=${CLE_TERMINAL}; eduweb_bureau_vote.sig=${sig}`;
};
async function poster(chemin, champs) {
  const r = await fetch(racine + chemin, {
    method: 'POST', redirect: 'manual', body: new URLSearchParams(champs),
    headers: { 'sec-fetch-site': 'same-origin', ...(terminal ? { cookie: cookieTerminal() } : {}) },
  });
  assert.equal(r.status, 302, chemin + ' : redirection attendue');
  const loc = new URL(r.headers.get('location'), racine);
  return { type: loc.searchParams.get('mt'), message: loc.searchParams.get('mm') || '' };
}
const identifier = (nom, prenom, anneeEntree, anneeDiplome) => poster('/elections/aidus/identifier', { nom, prenom, anneeEntree, anneeDiplome });

test('en ligne : sans adresse sur la liste électorale, pas de vote en ligne ; conseil selon la phase', async () => {
  const r = await identifier('Kouamé', 'Aya', '2015', '2017');
  assert.equal(r.type, 'error');
  assert.match(r.message, /Aucune adresse e-mail n’est enregistrée pour vous sur la liste électorale/);
  assert.match(r.message, /la liste électorale ne change pas pendant le vote/, 'vote ouvert : seulement le bureau de vote');
  assert.doesNotMatch(r.message, /demandez au Comité/);
  assert.equal(session.election.electeurId, undefined, 'pas d’identification');
  S = scrutin('test');
  session = {};
  const t = await identifier('Kouamé', 'Aya', '2015', '2017');
  assert.match(t.message, /demandez au Comité électoral d’ajouter votre adresse avant l’ouverture du vote/);
  const vide = await identifier('Diallo', 'Fatou', '2019', '2021');
  assert.match(vide.message, /Aucune adresse e-mail/, 'champ e-mail vide');
  assert.equal(envois.length, 0);
});

test('en ligne : code envoyé seulement à une adresse de la liste, jamais de pièce d’identité', async () => {
  const id = await identifier('Assa', 'Mathieu', '1990', '1992');
  assert.equal(id.type, null, 'identification réussie (simple redirection)');
  assert.equal(session.election.electeurId, 'e1');
  assert.deepEqual(session.election.emailsMasques, [el.masquerEmail('mathieu.assa@exemple.ci')]);
  const autre = await poster('/elections/aidus/voter', { candidat: 'c1', email: 'pirate@exemple.ci' });
  assert.deepEqual(autre, { type: 'error', message: 'Utilisez l’adresse e-mail qui figure pour vous sur la liste électorale.' });
  assert.equal(envois.length, 0, 'aucun code envoyé à une adresse hors liste');
  assert.equal(attentes.length, 0);
  const ok = await poster('/elections/aidus/voter', { candidat: 'c1', email: ' Mathieu.Assa@Exemple.ci ' });
  assert.equal(ok.type, null);
  assert.deepEqual(envois.map((x) => x.to), ['mathieu.assa@exemple.ci']);
  assert.equal(attentes.length, 1);
  assert.equal(attentes[0].mode, 'en_ligne');
  assert.equal(attentes[0].email, 'mathieu.assa@exemple.ci');
  assert.ok(!('cni' in attentes[0]) && !('pieceId' in attentes[0]), 'ni numéro ni photo de pièce');
  assert.ok(!JSON.stringify(session).match(/cni|piece/i), 'rien sur une pièce dans la session');
});

test('en ligne : une adresse de la liste ne confirme qu’un seul vote', async () => {
  emargements.push({ electeurId: 'autre', email: 'mathieu.assa@exemple.ci', voteLe: new Date() });
  await identifier('Assa', 'Mathieu', '1990', '1992');
  const r = await poster('/elections/aidus/voter', { candidat: 'c1', email: 'mathieu.assa@exemple.ci' });
  assert.match(r.message, /a déjà servi à confirmer un vote/);
  assert.equal(envois.length, 0);
});

test('bureau de vote : adresse facultative, jamais une adresse hors de la liste de l’électeur', async () => {
  terminal = true;
  // Électeur sans adresse : identifié au bureau (identité contrôlée sur place)
  const id = await identifier('Kouamé', 'Aya', '2015', '2017');
  assert.equal(id.type, null);
  assert.equal(session.election.electeurId, 'e2');
  // L'adresse d'un autre électeur (ou toute adresse hors liste) est refusée : elle lui fermerait le vote en ligne
  const vol = await poster('/elections/aidus/voter', { candidat: 'c1', email: 'mathieu.assa@exemple.ci' });
  assert.equal(vol.type, 'error');
  assert.match(vol.message, /Au bureau de vote, l’adresse e-mail est facultative/);
  assert.equal(attentes.length, 0);
  // Sans adresse : vote enregistré en attente de validation au bureau, sans code
  const ok = await poster('/elections/aidus/voter', { candidat: 'c1', email: '' });
  assert.equal(ok.type, null);
  assert.equal(attentes.length, 1);
  assert.equal(attentes[0].mode, 'presentiel');
  assert.equal(attentes[0].email, null);
  assert.equal(attentes[0].codeHash, null);
  assert.equal(envois.length, 0, 'aucun code au bureau de vote');
  // Électeur avec adresse sur la liste : il peut l'indiquer
  session = {};
  await identifier('Assa', 'Mathieu', '1990', '1992');
  const sienne = await poster('/elections/aidus/voter', { candidat: 'c1', email: 'mathieu.assa@exemple.ci' });
  assert.equal(sienne.type, null);
  assert.equal(attentes[1].email, 'mathieu.assa@exemple.ci');
});

test('Comité électoral : import des adresses hors du vote, journalisé sans les adresses', async () => {
  acteur = { id: 'sa', name: 'Comité', email: 'sa@exemple.ci', role: 'admin', isSuperAdmin: true, permissions: '' };
  const lignes = [
    'Nom ; Prénoms ; Année d’entrée ; Année du diplôme ; E-mail',
    'Kouamé ; Aya ; 2015 ; 2017 ; aya.kouame@exemple.ci',
    'Diallo ; Fatou ; 2019 ; 2021 ; mathieu.assa@exemple.ci',
    'Inconnu ; Personne ; 2000 ; 2002 ; x@exemple.ci',
  ].join('\n');
  // Pendant le vote : refusé, rien ne change
  const pendant = await poster('/admin/elections/emails', { import: lignes });
  assert.deepEqual(pendant, { type: 'error', message: 'Le vote est en cours : la liste électorale ne change pas pendant le vote.' });
  assert.equal(electeurs[1].emails, null);
  assert.equal(journal.length, 0);
  // Avant l'ouverture : ajout, adresse d'un autre électeur refusée, électeur introuvable signalé
  S = scrutin('attente');
  const r = await poster('/admin/elections/emails', { import: lignes });
  assert.equal(r.type, 'success');
  assert.match(r.message, /1 électeur\(s\) mis à jour/);
  assert.match(r.message, /1 sans électeur correspondant \(ligne 4\)/);
  assert.match(r.message, /1 avec une adresse déjà attribuée à un autre électeur \(3\)/);
  assert.equal(electeurs[1].emails, 'aya.kouame@exemple.ci');
  assert.equal(electeurs[2].emails, '', 'adresse d’un autre électeur jamais attribuée');
  assert.equal(journal.length, 1);
  assert.equal(journal[0].action, 'Adresses e-mail ajoutées à la liste électorale');
  assert.match(journal[0].details, /Mme KOUAMÉ Aya/, 'le journal nomme l’électeur concerné');
  assert.doesNotMatch(journal[0].details, /@/, 'jamais d’adresse au journal');
  // Clos avec des votes réels : refusé
  S = { ...scrutin('ouvert'), debut: new Date(Date.now() - 10 * H), fin: new Date(Date.now() - H) };
  emargements.push({ electeurId: 'e1', email: null, voteLe: new Date(Date.now() - 5 * H) });
  base.emargement.count = async ({ where }) => emargements.filter((m) => !where || !where.voteLe || m.voteLe >= where.voteLe.gte).length;
  const clos = await poster('/admin/elections/emails', { import: lignes });
  assert.deepEqual(clos, { type: 'error', message: 'Le vote est clos : la liste électorale ne change plus.' });
  assert.equal(journal.length, 1);
});

test('identification : « déjà voté » sans date ni heure', async () => {
  emargements.push({ electeurId: 'e1', email: 'mathieu.assa@exemple.ci', voteLe: new Date('2026-10-29T09:42:00Z') });
  const r = await identifier('Assa', 'Mathieu', '1990', '1992');
  assert.deepEqual(r, { type: 'error', message: 'Cet électeur a déjà voté. Un électeur ne vote qu’une fois.' });
  assert.doesNotMatch(r.message, /2026|09|GMT/, 'aucune indication sur le moment du vote d’un tiers');
});

// En dernier : le plafond par connexion reste atteint pour la suite du fichier
test('identification : consultations réussies plafonnées par connexion (pas au bureau de vote)', async () => {
  let refus = null, n = 0;
  for (; n < 40 && !refus; n++) {
    session = {};
    const r = await identifier('Kouamé', 'Aya', '2015', '2017');
    if (/Trop de tentatives/.test(r.message)) refus = n;
  }
  assert.ok(refus !== null && refus <= 30, `plafond atteint (après ${refus} identifications réussies)`);
  // Le terminal du bureau de vote (connexion partagée par tous les électeurs du bureau) n'est pas plafonné
  terminal = true; session = {};
  const bureau = await identifier('Kouamé', 'Aya', '2015', '2017');
  assert.equal(bureau.type, null);
  assert.equal(session.election.electeurId, 'e2');
});

test('journal des opérations : empreintes affichées sur 16 caractères (relevé des observateurs)', async () => {
  const ejs = require('ejs');
  const path = require('path');
  const src = require('fs').readFileSync(path.join(__dirname, '..', 'views', 'election-journal.ejs'), 'utf8');
  assert.match(src, /e\.empreinte\.slice\(0, 16\)/);
  assert.match(src, /verification\.derniere\.slice\(0, 16\)/);
  assert.ok(ejs);
});
