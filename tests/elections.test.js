// Élection en ligne (AIDUS) : phases et réinitialisation, contrôle d'identité par la
// liste électorale (sans aucune pièce d'identité), import des adresses e-mail, code de
// confirmation, secret du vote (le bulletin n'a ni électeur ni date), affiche
// officielle (ordre fixe), accès du bureau de vote à l'émargement, pages.
// Exécution : npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const ejs = require('ejs');
const el = require('../services/elections');

const S = {
  id: 'aidus-2026', titre: 'Élection du Président de l’AIDUS', sousTitre: null,
  debut: new Date('2026-10-29T09:00:00Z'), fin: new Date('2026-10-29T16:00:00Z'),
  reinitialiserA: new Date('2026-10-28T16:00:00Z'), reinitialiseLe: null, resultatsPublies: false,
};
const d = (iso) => new Date(iso);

test('phases du scrutin (heure GMT) et échéance de réinitialisation', () => {
  assert.equal(el.phase(S, d('2026-10-27T10:00:00Z')), 'test');
  assert.equal(el.phase(S, d('2026-10-28T15:59:59Z')), 'test');
  assert.equal(el.phase({ ...S, reinitialiseLe: d('2026-10-28T16:00:00Z') }, d('2026-10-28T17:00:00Z')), 'attente');
  assert.equal(el.phase({ ...S, reinitialiseLe: d('2026-10-28T16:00:00Z') }, d('2026-10-29T09:00:00Z')), 'ouvert');
  assert.equal(el.phase({ ...S, reinitialiseLe: d('2026-10-28T16:00:00Z') }, d('2026-10-29T16:00:00Z')), 'clos');
  // Réinitialisation manuelle avant l'échéance : fin des tests
  assert.equal(el.phase({ ...S, reinitialiseLe: d('2026-10-27T18:00:00Z') }, d('2026-10-27T18:05:00Z')), 'attente');
  // Sans date de test, ou date de test après l'ouverture : la réinitialisation se fait au plus tard à l'ouverture
  assert.deepEqual(el.echeanceReinitialisation({ ...S, reinitialiserA: null }), S.debut);
  assert.deepEqual(el.echeanceReinitialisation({ ...S, reinitialiserA: d('2026-11-01T00:00:00Z') }), S.debut);
  assert.ok(el.voteOuvert('test') && el.voteOuvert('ouvert') && !el.voteOuvert('attente') && !el.voteOuvert('clos'));
});

test('réinitialisation automatique : une seule fois, votes effacés, dans une transaction, inscrite au journal', async () => {
  const appels = [];
  let reinitialiseLe = null;
  let donnees = null;
  const journal = [];
  const tx = {
    scrutin: {
      updateMany: async ({ where, data }) => { appels.push('verrou'); if (where.reinitialiseLe === null && !reinitialiseLe) { reinitialiseLe = data.reinitialiseLe; donnees = data; return { count: 1 }; } return { count: 0 }; },
      findUnique: async () => ({ ...S, reinitialiseLe }),
    },
    electeur: { updateMany: async () => appels.push('compteurs') },
    bulletin: { deleteMany: async () => appels.push('bulletins') },
    emargement: { deleteMany: async () => appels.push('emargements'), count: async ({ where }) => (where.voteLe ? 0 : 3) },
    $queryRaw: async () => [],
    journalElection: { findFirst: async () => null, create: async ({ data }) => { journal.push(data); return data; } },
    voteEnAttente: { deleteMany: async () => appels.push('attentes') },
  };
  const prisma = { $transaction: async (fn) => fn(tx), scrutin: { findUnique: async () => ({ ...S, reinitialiseLe }) } };
  // Avant l'échéance : rien
  assert.equal((await el.assurerReinitialisation(prisma, S, d('2026-10-28T12:00:00Z'))).reinitialiseLe, null);
  assert.deepEqual(appels, []);
  // Après : verrou puis effacement
  const apres = await el.assurerReinitialisation(prisma, S, d('2026-10-28T16:00:05Z'));
  assert.ok(apres.reinitialiseLe);
  assert.deepEqual(appels, ['verrou', 'bulletins', 'emargements', 'attentes', 'compteurs']);
  assert.equal(donnees.terminalCle, null, 'terminaux de test révoqués');
  assert.equal(journal.length, 1, 'réinitialisation inscrite au journal');
  assert.equal(journal[0].acteur, el.ACTEUR_SYSTEME);
  assert.match(journal[0].details, /3 vote\(s\) de test effacé/);
  // Une autre instance qui arrive juste après : le verrou est déjà pris, rien n'est effacé
  appels.length = 0;
  await el.assurerReinitialisation(prisma, S, d('2026-10-28T16:00:06Z'));
  assert.deepEqual(appels, ['verrou']);
});

const LISTE = [
  { id: '1', nom: 'ASSA', prenom: 'Achy Mathieu', anneeEntree: 1990, anneeDiplome: 1992, arriveeEn: 1990 },
  { id: '2', nom: 'KOUAMÉ', prenom: 'Aya Marie-Claire', anneeEntree: 2015, anneeDiplome: 2017, arriveeEn: null },
  { id: '3', nom: 'Diallo', prenom: 'Fatou', anneeEntree: 2019, anneeDiplome: 2021, arriveeEn: 2018 },
];

test('identification : nom, prénom(s) et années contrôlés avec la liste électorale', () => {
  const t = (saisie) => { const r = el.trouverElecteur(LISTE, saisie); return r && r.id ? r.id : r; };
  assert.equal(t({ nom: 'assa', prenom: 'Mathieu', anneeEntree: '1990', anneeDiplome: '1992' }), '1');
  assert.equal(t({ nom: 'Kouame', prenom: 'aya marie claire', anneeEntree: 2015, anneeDiplome: 2017 }), '2', 'accents, casse, tirets');
  assert.equal(t({ nom: 'Mathieu', prenom: 'Assa', anneeEntree: 1990, anneeDiplome: 1992 }), '1', 'nom et prénom inversés');
  assert.equal(t({ nom: 'Diallo', prenom: 'Fatou', anneeEntree: 2018, anneeDiplome: 2021 }), '3', 'colonne « Arrivée en »');
  assert.equal(t({ nom: 'assa', prenom: 'Mathieu', anneeEntree: 1990, anneeDiplome: 1993 }), null, 'année du diplôme fausse');
  assert.equal(t({ nom: 'assa', prenom: 'Mathieu', anneeEntree: 1991, anneeDiplome: 1992 }), null, 'année d’entrée fausse');
  assert.equal(t({ nom: 'assa', prenom: 'Jean', anneeEntree: 1990, anneeDiplome: 1992 }), null, 'prénom faux');
  assert.equal(t({ nom: 'ass', prenom: 'Mathieu', anneeEntree: 1990, anneeDiplome: 1992 }), null, 'nom incomplet');
  const homonymes = LISTE.concat([{ id: '4', nom: 'ASSA', prenom: 'Mathieu', anneeEntree: 1990, anneeDiplome: 1992 }]);
  assert.equal(el.trouverElecteur(homonymes, { nom: 'assa', prenom: 'Mathieu', anneeEntree: 1990, anneeDiplome: 1992 }), 'ambigu');
});

test('aucune pièce d’identité : ni numéro, ni photo, dans le service de l’élection', () => {
  for (const f of ['pieceValide', 'clePiece', 'formatPiece', 'normPiece', 'optimiserPiece', 'formatImage', 'supprimerPieces']) {
    assert.equal(el[f], undefined, f + ' retiré');
  }
  const src = require('fs').readFileSync(require.resolve('../services/elections'), 'utf8');
  assert.doesNotMatch(src, /electionPiece|pieceId|horodatage/);
});

test('import des adresses e-mail dans la liste électorale (Comité électoral)', () => {
  const r = el.lireImportEmails([
    'Nom ; Prénoms ; Année d’entrée ; Année du diplôme ; E-mail',
    '# commentaire',
    '',
    'Assa ; Mathieu ; 1990 ; 1992 ; Mathieu.Assa@Gmail.com',
    'Kouamé\tAya Marie-Claire\t2015\t2017\taya@exemple.ci, aya2@exemple.ci',
    'Diallo ; Fatou ; 2019 ; 2021 ; fatou@exemple.ci ; fatou@exemple.ci',
    'Koné ; Ali ; 1990',
    'Koné ; Ali ; 19 ; 1992 ; ali@exemple.ci',
    'Koné ; Ali ; 1990 ; 1992 ; pas-une-adresse',
  ].join('\r\n'));
  assert.equal(r.length, 6, 'en-tête, commentaire et ligne vide ignorés');
  assert.deepEqual(r[0], { ligne: 4, saisie: { nom: 'Assa', prenom: 'Mathieu', anneeEntree: '1990', anneeDiplome: '1992' }, emails: ['mathieu.assa@gmail.com'] });
  assert.deepEqual(r[1].emails, ['aya@exemple.ci', 'aya2@exemple.ci'], 'tabulations, plusieurs adresses');
  assert.deepEqual(r[2].emails, ['fatou@exemple.ci'], 'doublon retiré');
  assert.deepEqual(r.slice(3).map((x) => [x.ligne, x.erreur]), [[7, 'format'], [8, 'annees'], [9, 'email']]);
  // L'électeur est retrouvé comme à l'identification (nom, prénom(s), années)
  assert.equal(el.trouverElecteur(LISTE, r[1].saisie).id, '2');
  // En-tête placé après un commentaire : ignoré aussi
  assert.equal(el.lireImportEmails('# liste\nNom;Prénoms;Entrée;Diplôme;E-mail\nAssa;Mathieu;1990;1992;m@a.ci').length, 1);
  assert.equal(el.fusionnerEmails('a@x.ci, B@x.ci', ['b@x.ci', 'c@x.ci']), 'a@x.ci, b@x.ci, c@x.ci');
  assert.equal(el.fusionnerEmails(null, ['c@x.ci']), 'c@x.ci');
  assert.deepEqual(el.emailsListe({ emails: el.fusionnerEmails('', ['c@x.ci']) }), ['c@x.ci']);
});

test('code de confirmation : 6 chiffres, haché, comparé à temps constant', () => {
  for (let k = 0; k < 50; k++) assert.match(el.genererCode(), /^\d{6}$/);
  const attente = { id: 'abc' };
  attente.codeHash = el.hacherCode('abc', '123456');
  assert.ok(el.codeJuste(attente, '123456'));
  assert.ok(el.codeJuste(attente, ' 123456 '));
  assert.ok(!el.codeJuste(attente, '123457'));
  assert.ok(!el.codeJuste(attente, '12345'));
  assert.ok(!el.codeJuste({ ...attente, id: 'autre' }, '123456'), 'code lié au vote en attente');
  assert.notEqual(attente.codeHash, '123456');
  assert.equal(el.masquerEmail('jean.dupont@gmail.com'), 'je••••••@gmail.com');
});

test('terminal du bureau de vote : clé du scrutin, révocable, inactive après la clôture', () => {
  // Scrutin en cours à l’instant du test (la date réelle du 29 octobre 2026 est passée)
  const ouvert = { ...S, reinitialiseLe: d('2026-10-28T16:00:00Z'), debut: new Date(Date.now() - 3600000), fin: new Date(Date.now() + 3600000), terminalCle: 'cle-aleatoire-123' };
  assert.ok(el.terminalValide(ouvert, 'cle-aleatoire-123'));
  assert.ok(!el.terminalValide(ouvert, 'aidus-2026'), 'l’ancien cookie constant ne vaut plus rien');
  assert.ok(!el.terminalValide(ouvert, ''));
  assert.ok(!el.terminalValide({ ...ouvert, terminalCle: null }, 'cle-aleatoire-123'), 'révoqué');
  assert.ok(!el.terminalValide({ ...ouvert, debut: d('2020-01-01T09:00:00Z'), fin: d('2020-01-01T16:00:00Z') }, 'cle-aleatoire-123'), 'vote clos');
});

test('libellés de date : « le jeudi 29 octobre 2026, de 09 h 00 à 16 h 00 GMT », bouton calculé', () => {
  assert.equal(el.plageGmt(S), 'le jeudi 29 octobre 2026, de 09 h 00 à 16 h 00 GMT');
  const attente = { ...S, reinitialiseLe: d('2026-10-28T16:00:00Z') };
  assert.equal(el.bouton(attente, d('2026-10-28T18:00:00Z')).libelle, 'Élection du Président de l’AIDUS — jeudi 29 octobre, 9 h – 16 h GMT');
  const decale = { ...attente, debut: d('2026-10-30T08:30:00Z'), fin: d('2026-10-30T17:00:00Z') };
  assert.equal(el.bouton(decale, d('2026-10-28T18:00:00Z')).libelle, 'Élection du Président de l’AIDUS — vendredi 30 octobre, 8 h 30 – 17 h GMT', 'suit les dates modifiées');
});

test('lien de connexion du bureau de vote : signé, sans donnée personnelle, valable 30 minutes', () => {
  const t0 = Date.now();
  const j = el.jetonBureau('membre-1', t0);
  assert.deepEqual(el.lireJetonBureau(j, t0 + 60000), { membreId: 'membre-1', emisLe: t0 });
  assert.doesNotMatch(Buffer.from(j.split('.')[0], 'base64url').toString(), /@/);
  assert.equal(el.lireJetonBureau(j, t0 + 31 * 60000), null, 'expiré');
  assert.equal(el.lireJetonBureau(el.jetonBureau('membre-2', t0).split('.')[0] + '.' + j.split('.')[1], t0), null, 'signature d’un autre membre');
  assert.equal(el.lireJetonBureau('n.importe.quoi', t0), null);
  assert.equal(el.lireJetonBureau('', t0), null);
  assert.equal(el.lireJetonBureau(j + './../../admin/elections/effacer-tests', t0 + 1000), null, 'jeton prolongé (traversée de chemin) refusé');
  assert.equal(el.lireJetonBureau(j + '.x', t0 + 1000), null, 'trois parties refusées');
});

test('messages après redirection : paramètres placés avant l’ancre', () => {
  const { go } = require('../middleware/auth');
  let cible = null;
  go({ redirect: (u) => { cible = u; } }, '/elections/aidus#vote', 'error', 'Code faux');
  assert.equal(cible, '/elections/aidus?mt=error&mm=Code%20faux#vote');
  go({ redirect: (u) => { cible = u; } }, '/admin?x=1', 'success', 'OK');
  assert.equal(cible, '/admin?x=1&mt=success&mm=OK');
});

test('secret du vote : bulletins sans électeur ni date, urne permutée au hasard (sans suppression), choix jamais en base avant le vote', async () => {
  const crees = { ordres: new Set() };
  const urne = ['c1', 'c3', 'c1', 'c2', 'c3', 'c1'].map((c, i) => ({ id: 'b' + i, candidatId: c }));
  let urneCourante = urne;
  const tx = {
    $queryRaw: async (morceaux) => { crees.verrou = morceaux.join('?'); return []; },
    $executeRaw: async (morceaux, valeurs) => {
      crees.requete = morceaux.join('?');
      const p = valeurs.values; // [id, candidat, id, candidat, …]
      crees.ids = p.filter((x, i) => i % 2 === 0);
      crees.bulletins = p.filter((x, i) => i % 2 === 1);
      crees.ordres.add(crees.bulletins.join(','));
    },
    voteEnAttente: { findUnique: async () => ({ id: 'w', scrutinId: S.id, electeurId: 'e1', candidatId: '', email: 'a@b.ci', mode: 'en_ligne', ip: '1.2.3.4', terminal: 't' }), deleteMany: async () => {} },
    emargement: { create: async ({ data }) => { crees.emargement = data; } },
    bulletin: {
      findMany: async () => urneCourante,
      deleteMany: async () => { crees.urneVidee = true; },
      // Nouveau bulletin d'abord, puis l'urne entière (nouveau compris) est permutée
      create: async ({ data }) => { crees.nouveau = data; urneCourante = urne.concat([{ id: 'bN', candidatId: data.candidatId }]); return { id: 'bN', ...data }; },
    },
  };
  const prisma = { $transaction: async (fn) => fn(tx) };
  await assert.rejects(el.enregistrerVote(prisma, { id: 'w', scrutinId: S.id }, ''), /choix absent/);
  for (let k = 0; k < 40; k++) await el.enregistrerVote(prisma, { id: 'w', scrutinId: S.id }, 'c2');
  assert.match(crees.verrou, /FOR UPDATE/, 'un enregistrement à la fois');
  assert.ok(!crees.urneVidee, 'aucun bulletin supprimé (la base l’interdit le jour du scrutin)');
  assert.match(crees.requete, /UPDATE "Bulletin"/);
  assert.deepEqual(crees.ids, ['b0', 'b1', 'b2', 'b3', 'b4', 'b5', 'bN'], 'toute l’urne, nouveau bulletin compris, est permutée');
  assert.equal(crees.bulletins.length, 7);
  assert.deepEqual(crees.bulletins.slice().sort(), ['c1', 'c1', 'c1', 'c2', 'c2', 'c3', 'c3'], 'la permutation ne change pas le décompte (nouveau vote inclus)');
  assert.deepEqual(Object.keys(crees.nouveau).sort(), ['candidatId', 'scrutinId'], 'ni électeur, ni date, ni identifiant prévisible');
  assert.ok(crees.ordres.size > 5, 'ordre de l’urne tiré au hasard à chaque vote');
  assert.equal(crees.emargement.electeurId, 'e1');
  assert.ok(!('candidatId' in crees.emargement), 'l’émargement ne dit pas pour qui');
  assert.deepEqual(Object.keys(crees.emargement).sort(), ['electeurId', 'email', 'ip', 'mode', 'scrutinId', 'terminal'], 'aucune pièce d’identité (ni numéro, ni photo) dans l’émargement');
});

test('résultats visibles : public après publication et clôture ; super admin en test et après clôture', () => {
  assert.ok(!el.resultatsVisibles(S, 'ouvert', false));
  assert.ok(!el.resultatsVisibles(S, 'ouvert', true), 'personne pendant le vrai vote');
  assert.ok(el.resultatsVisibles(S, 'test', true));
  assert.ok(!el.resultatsVisibles(S, 'test', false));
  assert.ok(el.resultatsVisibles(S, 'clos', true));
  assert.ok(!el.resultatsVisibles(S, 'clos', false));
  assert.ok(el.resultatsVisibles({ ...S, resultatsPublies: true }, 'clos', false));
  assert.equal(el.bouton(S, d('2026-10-27T10:00:00Z')).phase, 'test');
  const clos = { ...S, reinitialiseLe: d('2026-10-28T16:00:00Z') };
  assert.equal(el.bouton(clos, d('2026-11-15T00:00:00Z'), false), null, 'sans maintien : bouton retiré 10 jours après');
  // Maintien permanent (5 décembre 2026 – 1er janvier 2027), toujours possible par le 3e paramètre
  assert.equal(el.BOUTON_PERMANENT, false, 'bouton retiré de l’accueil (1er janvier 2027)');
  assert.equal(el.bouton(clos, d('2027-01-01T12:00:00Z')), null, 'vote clos depuis plus de 10 jours : aucun bouton sur l’accueil');
  assert.deepEqual(el.bouton(clos, d('2026-12-05T12:00:00Z'), true), { phase: 'clos', libelle: 'Élection du Président de l’AIDUS : vote clos' });
  assert.equal(el.bouton({ ...clos, resultatsPublies: true }, d('2027-03-01T00:00:00Z'), true).libelle, 'Élection du Président de l’AIDUS : les résultats');
  assert.equal(el.bouton({ ...clos, debut: d('2027-03-10T09:00:00Z'), fin: d('2027-03-10T16:00:00Z') }, d('2027-03-01T00:00:00Z')).phase, 'attente', 'nouvelles dates de vote : le bouton revient de lui-même');
});

function page(locals) {
  return new Promise((ok, ko) => ejs.renderFile(path.join(__dirname, '..', 'views', 'election.ejs'), locals, (e, h) => (e ? ko(e) : ok(h))));
}
const base = {
  brouillon: {}, plageGmt: el.plageGmt, v: () => 'test', proposerNul: false,
  s: S, ph: 'test', candidats: [{ id: 'a', nom: 'BROU BOKA', presentation: null, photoUrl: 'https://x.test/brou.jpg' }, { id: 'b', nom: 'Lydie Yolande Abokan Dogbo', presentation: null, photoUrl: null }, { id: 'c', nom: 'Pascald DJADOU', presentation: 'Programme' }],
  part: { electeurs: 392, votants: 0, taux: 0, presentiel: 0, enLigne: 0 }, resultats: null, superAdmin: false,
  st: {}, attente: null, bureau: false, candidatChoisi: null, formatGmt: el.formatGmt, minutesCode: 15,
};

test('page de vote : affiche officielle (ordre fixe), étapes, sans pièce d’identité, processus expliqué', async () => {
  const id = await page({ ...base, etape: 'identification' });
  assert.doesNotMatch(id, /typePiece|numeroPiece|passeport/, 'aucune pièce d’identité demandée');
  assert.match(id, /une <strong>adresse e-mail doit figurer pour vous sur la liste électorale<\/strong>/);
  assert.match(id, /Aucune pièce d’identité n’est demandée ni enregistrée/, 'processus expliqué');
  assert.match(id, /Période de test/);
  assert.match(id, /Comment se déroule le vote/);
  assert.doesNotMatch(id, /hasard/);
  assert.match(id, /universite-senghor\.png/);
  assert.match(id, /Section Côte d’Ivoire \(AIDUS-CI\)/);
  const ordre = ['BROU BOKA', 'Lydie Yolande Abokan Dogbo', 'Pascald DJADOU'].map((n) => id.indexOf('affiche__nom">' + n));
  assert.ok(ordre.every((p, i) => p > 0 && (i === 0 || p > ordre[i - 1])), 'ordre de l’affiche respecté');
  assert.doesNotMatch(id, /type="radio" name="candidat"/, 'pas de case à cocher hors du bulletin');
  const bulletin = await page({ ...base, etape: 'bulletin', st: { nomAffiche: 'M. Jean KOFFI', aEmailListe: true, emailsMasques: ['je••••••@gmail.com'] } });
  assert.equal((bulletin.match(/type="radio" name="candidat"/g) || []).length, 3);
  assert.equal((bulletin.match(/class="affiche /g) || []).length, 1, 'une seule affiche sur le bulletin');
  assert.doesNotMatch(bulletin, /enctype=|type="file"|name="piece"|capture=|dlgPiece|election-piece\.js/, 'ni photo ni fichier');
  assert.match(bulletin, /name="email"[^>]*required/);
  assert.match(bulletin, /je••••••@gmail\.com/, 'adresse de la liste rappelée (masquée)');
  const bureau = await page({ ...base, etape: 'bulletin', bureau: true, st: { nomAffiche: 'M. Jean KOFFI', emailsMasques: [] } });
  assert.doesNotMatch(bureau, /name="email"[^>]*required/, 'e-mail facultatif au bureau de vote');
  assert.match(bureau, /name="email"[^>]*autocomplete="off"/, 'pas de saisie automatique sur le terminal du bureau');
  assert.doesNotMatch(bureau, /type="file"|name="piece"/);
  const code = await page({ ...base, etape: 'code', attente: { mode: 'en_ligne', email: 'a@b.ci' }, candidatChoisi: base.candidats[1] });
  assert.match(code, /name="code"/);
  assert.match(code, /Lydie Yolande Abokan Dogbo/);
  const ouvert = await page({ ...base, ph: 'attente', etape: 'identification' });
  assert.doesNotMatch(ouvert, /name="nom"/, 'pas de formulaire avant l’ouverture');
});

function pageEmargement(locals) {
  return new Promise((ok, ko) => ejs.renderFile(path.join(__dirname, '..', 'views', 'election-emargement.ejs'), locals, (e, h) => (e ? ko(e) : ok(h))));
}
test('liste d’émargement : connexion du bureau par e-mail, liste en direct, sans pièce d’identité', async () => {
  const commun = { s: S, formatGmt: el.formatGmt, plageGmt: el.plageGmt };
  const connexion = await pageEmargement({ ...commun, mode: 'connexion', jeton: null });
  assert.match(connexion, /action="\/elections\/aidus\/emargement\/connexion"/);
  assert.doesNotMatch(connexion, /<table/);
  const confirmer = await pageEmargement({ ...commun, mode: 'confirmer', jeton: 'abc.def' });
  assert.match(confirmer, /action="\/elections\/aidus\/emargement\/acces\/abc.def"/);
  const piege = await pageEmargement({ ...commun, mode: 'confirmer', jeton: 'a.b/../../admin' });
  assert.match(piege, /acces\/a\.b%2F\.\.%2F\.\.%2Fadmin"/, 'chemin encodé dans le formulaire');
  const electeurs = [
    { id: '1', civilite: 'M.', nom: 'ASSA', prenom: 'Mathieu', classe: '1990-1992', rang: 1, emargements: [{ voteLe: d('2026-10-29T09:42:00Z'), mode: 'en_ligne', email: 'a@b.ci', ip: '1.2.3.4' }] },
    { id: '2', civilite: 'Mme', nom: 'KOUAMÉ', prenom: 'Aya', classe: '2015-2017', emargements: [] },
  ];
  const liste = { ...commun, mode: 'liste', electeurs, part: { electeurs: 2, votants: 1, taux: 50, presentiel: 0, enLigne: 1 }, ph: 'ouvert', maintenant: d('2026-10-29T10:00:00Z') };
  const membre = await pageEmargement({ ...liste, acces: { superAdmin: false, membre: { nom: 'Awa', email: 'awa@bureau.ci' } } });
  assert.match(membre, /29\/10 09:42/);
  assert.match(membre, /Se déconnecter/);
  assert.doesNotMatch(membre, /Pièce|pieces\/|emVisionneuse|data-piece/, 'aucune colonne ni visionneuse de pièce');
  assert.doesNotMatch(membre, /1\.2\.3\.4|a@b\.ci/, 'ni IP ni e-mail des votants pour les membres');
  assert.equal((membre.match(/<th[ >]/g) || []).length, 4);
  assert.match(membre, /colspan="4"/);
  const admin = await pageEmargement({ ...liste, acces: { superAdmin: true, membre: null } });
  assert.match(admin, /1\.2\.3\.4/);
  assert.equal((admin.match(/<th[ >]/g) || []).length, 6);
  assert.match(admin, /colspan="6"/);
  assert.doesNotMatch(admin, /Se déconnecter/);
});

test('page de vote : terminal du bureau, « A voté ! », erreurs, changer de choix', async () => {
  const fait = await page({ ...base, etape: 'fait', st: { fait: { le: '2026-10-29T10:00:00Z', mode: 'en_ligne' } } });
  assert.match(fait, /A voté !/);
  assert.match(fait, /action="\/elections\/aidus\/annuler"[^>]*id="formSuivant"/, 'nouveau vote possible');
  const terminal = await page({ ...base, etape: 'fait', bureau: true, st: { fait: { le: '2026-10-29T10:00:00Z', mode: 'presentiel' } } });
  assert.match(terminal, /Électeur suivant/);
  assert.match(terminal, /data-secondes="15"/);
  const terminalId = await page({ ...base, etape: 'identification', bureau: true });
  assert.match(terminalId, /data-terminal-bureau/, 'parcours effacé après inactivité sur le terminal');
  const apresErreur = await page({ ...base, etape: 'bulletin', brouillon: { candidat: 'b', email: 'x@y.ci' }, st: { nomAffiche: 'M. K', emailsMasques: [] } });
  assert.match(apresErreur, /value="b" aria-label="Voter pour Lydie Yolande Abokan Dogbo" checked/, 'choix gardé après une erreur');
  assert.match(apresErreur, /value="x@y\.ci"/);
  const code = await page({ ...base, etape: 'code', attente: { mode: 'en_ligne', email: 'a@b.ci' }, candidatChoisi: base.candidats[0] });
  assert.match(code, /action="\/elections\/aidus\/changer"/);
  assert.match(code, /data-un-envoi/);
  assert.match(fait + code, /le jeudi 29 octobre 2026, de 09 h 00 à 16 h 00 GMT/);
});

test('bulletins nuls : aucune case cochée, confirmés, comptés à part ; pourcentages sur les exprimés', async () => {
  const prisma = {
    scrutinCandidat: { findMany: async () => [{ id: 'a', nom: 'BROU BOKA' }, { id: 'b', nom: 'Lydie Yolande Abokan Dogbo' }, { id: 'c', nom: 'Pascald DJADOU' }] },
    bulletin: { groupBy: async () => [{ candidatId: 'a', _count: { _all: 6 } }, { candidatId: 'b', _count: { _all: 3 } }, { candidatId: el.NUL, _count: { _all: 1 } }] },
  };
  const r = await el.resultats(prisma, S);
  assert.equal(r.total, 10);
  assert.equal(r.nuls, 1);
  assert.equal(r.exprimes, 9);
  assert.equal(r.pourcentageNuls, 10);
  assert.equal(r.pourcentageExprimes, 90);
  assert.deepEqual(r.lignes.map((l) => [l.nom, l.voix, l.pourcentage]), [['BROU BOKA', 6, 66.7], ['Lydie Yolande Abokan Dogbo', 3, 33.3], ['Pascald DJADOU', 0, 0]]);
  assert.ok(!r.lignes.some((l) => l.id === el.NUL), 'le bulletin nul n’est pas un candidat');
  const vide = await el.resultats({ ...prisma, bulletin: { groupBy: async () => [] } }, S);
  assert.deepEqual([vide.total, vide.exprimes, vide.nuls, vide.pourcentageNuls], [0, 0, 0, 0]);

  const st = { nomAffiche: 'M. K', emailsMasques: [], cni: 'CNI CI123456789' };
  const bulletin = await page({ ...base, etape: 'bulletin', st });
  assert.doesNotMatch(bulletin, /name="candidat"[^>]*required/, 'aucune case obligatoire');
  assert.match(bulletin, /id="confirmNul" hidden/, 'confirmation cachée tant qu’on n’envoie pas sans choix');
  assert.match(bulletin, /name="nul" value="1"/);
  assert.match(bulletin, /votre bulletin sera <strong>nul<\/strong>/);
  const aConfirmer = await page({ ...base, etape: 'bulletin', st, proposerNul: true });
  assert.doesNotMatch(aConfirmer, /id="confirmNul" hidden/, 'sans JavaScript : la confirmation s’affiche après l’erreur');
  const code = await page({ ...base, etape: 'code', attente: { mode: 'en_ligne', email: 'a@b.ci' }, candidatChoisi: { id: el.NUL, nom: 'Bulletin nul (aucun candidat)', nul: true } });
  assert.match(code, /election-choix-confirme--nul">Bulletin nul \(aucun candidat\)/);
  const res = await page({ ...base, etape: 'identification', superAdmin: true, resultats: { ...r } });
  assert.match(res, /Bulletins dans l’urne \(votants\)<\/th><td><strong>10<\/strong>/);
  assert.match(res, /Bulletins nuls \(aucune case cochée\)<\/th><td><strong>1<\/strong><\/td><td>10 % des bulletins/);
  assert.match(res, /Suffrages exprimés<\/th><td><strong>9<\/strong><\/td><td>90 % des bulletins/);
  assert.match(res, /66,7 %/);
});

test('votes réels (jour du scrutin) : jamais effacés, même par le super admin', async () => {
  const ouvert = { ...S, reinitialiseLe: d('2026-10-28T16:00:00Z') };
  assert.deepEqual(el.filtreVotesReels(ouvert), { scrutinId: S.id, voteLe: { gte: S.debut } });
  assert.equal(el.filtreVotesReels(S), null, 'période de test : aucun vote réel');
  let efface = false;
  const tx = {
    scrutin: { findUnique: async () => ouvert },
    emargement: { count: async ({ where }) => (where.voteLe ? 2 : 2), deleteMany: async () => { efface = true; } },
    bulletin: { deleteMany: async () => { efface = true; } },
  };
  await assert.rejects(el.effacerVotes(tx, S.id), (e) => e.code === 'VOTES_REELS');
  assert.ok(!efface);
});

test('journal des opérations : chaîné par empreintes, toute altération détectée', async () => {
  const entrees = [];
  const prisma = {
    $transaction: async (fn) => fn(prisma),
    $queryRaw: async (morceaux) => { prisma.verrou = morceaux.join('?'); return []; },
    journalElection: {
      findFirst: async () => (entrees.length ? entrees[entrees.length - 1] : null),
      create: async ({ data }) => { entrees.push(data); return data; },
    },
  };
  await el.journaliser(prisma, { scrutinId: S.id, acteur: 'Awa (super administrateur)', action: 'Candidat ajouté', details: '« X »' });
  await el.journaliser(prisma, { scrutinId: S.id, acteur: 'Awa (super administrateur)', action: 'Dates modifiées', details: 'clôture prolongée' });
  await el.journaliser(prisma, { scrutinId: S.id, acteur: el.ACTEUR_SYSTEME, action: 'Réinitialisation automatique' });
  assert.match(prisma.verrou, /pg_advisory_xact_lock/, 'une écriture à la fois');
  assert.equal(entrees[0].precedent, null);
  assert.equal(entrees[1].precedent, entrees[0].empreinte);
  assert.ok(entrees[1].createdAt > entrees[0].createdAt && entrees[2].createdAt > entrees[1].createdAt, 'ordre strict');
  const v = el.verifierJournal(entrees);
  assert.ok(v.ok);
  assert.equal(v.nombre, 3);
  assert.equal(v.derniere, entrees[2].empreinte);
  // Altérations faites directement en base : toutes visibles
  assert.ok(!el.verifierJournal([entrees[0], entrees[2]]).ok, 'entrée retirée');
  assert.ok(!el.verifierJournal([entrees[0], { ...entrees[1], details: 'clôture avancée' }, entrees[2]]).ok, 'entrée modifiée');
  assert.ok(!el.verifierJournal([entrees[0], entrees[1], { ...entrees[2], acteur: 'Quelqu’un d’autre' }]).ok, 'auteur modifié');
  assert.equal(el.verifierJournal([]).ok, true);
  const acteur = el.acteurDe({ session: { user: { id: 'u1', name: 'Awa Koné' } }, ip: '1.2.3.4' });
  assert.deepEqual(acteur, { acteur: 'Awa Koné (super administrateur)', acteurId: 'u1', ip: '1.2.3.4' });
});

function pageJournal(locals) {
  return new Promise((ok, ko) => ejs.renderFile(path.join(__dirname, '..', 'views', 'election-journal.ejs'), locals, (e, h) => (e ? ko(e) : ok(h))));
}
test('page du journal : connexion, garanties, contrôles de l’urne, opérations', async () => {
  const commun = { s: S, formatGmt: el.formatGmt, plageGmt: el.plageGmt };
  const connexion = await pageJournal({ ...commun, mode: 'connexion' });
  assert.match(connexion, /name="page" value="journal"/);
  assert.doesNotMatch(connexion, /journal-entree/);
  const entrees = [];
  const prisma = { $transaction: async (fn) => fn(prisma), $queryRaw: async () => [], journalElection: { findFirst: async () => entrees[entrees.length - 1] || null, create: async ({ data }) => { entrees.push(data); return data; } } };
  await el.journaliser(prisma, { scrutinId: S.id, acteur: 'Awa (super administrateur)', action: 'Candidat modifié', details: '« A » : nom « A » → « B »' });
  const locaux = {
    ...commun, mode: 'journal', candidat: { nom: 'BROU BOKA' },
    acces: { superAdmin: false, membre: { nom: 'Kouassi', email: 'k@x.ci', role: 'candidat' } },
    entrees: entrees.slice().reverse(), verification: el.verifierJournal(entrees),
    controle: { emargements: 4, bulletins: 4, coherent: true }, part: { votants: 4, electeurs: 392, taux: 1 }, ph: 'ouvert', votesReels: 4, maintenant: d('2026-10-29T11:00:00Z'),
  };
  const h = await pageJournal(locaux);
  assert.match(h, /Journal intègre/);
  assert.match(h, /Urne cohérente/);
  assert.match(h, /Candidat modifié/);
  assert.match(h, /nom « A » → « B »/);
  assert.match(h, /candidat ou représentant de BROU BOKA/);
  assert.doesNotMatch(h, /Liste d’émargement<\/a>/, 'pas de lien vers l’émargement pour un représentant');
  const altere = await pageJournal({ ...locaux, verification: el.verifierJournal([{ ...entrees[0], details: 'falsifié' }]), controle: { emargements: 4, bulletins: 5, coherent: false } });
  assert.match(altere, /Chaîne rompue/);
  assert.match(altere, /Urne incohérente/);
});

test('liste d’émargement : votants en tête (plus récent d’abord, rang d’émargement), puis les autres', async () => {
  const electeurs = [
    { id: 'a', nom: 'ASSA', prenom: 'A', classe: 'x', emargements: [] },
    { id: 'b', nom: 'BENE', prenom: 'B', classe: 'x', emargements: [{ voteLe: d('2026-10-29T09:10:00Z'), mode: 'en_ligne', cni: 'CNI CI000000001' }] },
    { id: 'c', nom: 'COFFI', prenom: 'C', classe: 'x', emargements: [] },
    { id: 'd', nom: 'DIALLO', prenom: 'D', classe: 'x', emargements: [{ voteLe: d('2026-10-29T11:30:00Z'), mode: 'presentiel', cni: 'CNI CI000000002' }] },
    { id: 'e', nom: 'EKRA', prenom: 'E', classe: 'x', emargements: [{ voteLe: d('2026-10-29T09:05:00Z'), mode: 'en_ligne', cni: 'CNI CI000000003' }] },
  ];
  const o = el.ordreEmargement(electeurs);
  assert.deepEqual(o.map((e) => e.id), ['d', 'b', 'e', 'a', 'c']);
  assert.deepEqual(o.map((e) => e.rang), [3, 2, 1, null, null], 'rang = ordre chronologique des votes');
  assert.deepEqual(electeurs.map((e) => e.id), ['a', 'b', 'c', 'd', 'e'], 'liste d’origine inchangée');
  const h = await pageEmargement({ s: S, formatGmt: el.formatGmt, plageGmt: el.plageGmt, mode: 'liste', electeurs: o,
    part: { electeurs: 5, votants: 3, taux: 60, presentiel: 1, enLigne: 2 }, ph: 'ouvert', maintenant: d('2026-10-29T12:00:00Z'), acces: { superAdmin: false, membre: { nom: 'Awa', email: 'awa@bureau.ci' } } });
  assert.match(h, /Ont voté : 3 — du plus récent au plus ancien/);
  assert.match(h, /N’ont pas encore voté : 2 — par ordre alphabétique/);
  const positions = ['Ont voté : 3', 'DIALLO', 'BENE', 'EKRA', 'N’ont pas encore voté : 2', 'ASSA', 'COFFI'].map((x) => h.indexOf(x));
  assert.ok(positions.every((p, i) => p > 0 && (i === 0 || p > positions[i - 1])), 'votants en tête, puis séparation, puis les autres');
});

test('liste d’émargement : un représentant de candidat est renvoyé vers le journal', async () => {
  const h = await pageEmargement({ s: S, formatGmt: el.formatGmt, plageGmt: el.plageGmt, mode: 'connexion', jeton: null, refuse: true });
  assert.match(h, /journal des opérations/);
  assert.match(h, /name="page" value="emargement"/);
});

test('administration : suffrages exprimés et taux de bulletins nuls en évidence ; masqués pendant le vote', async () => {
  const rendre = (locaux) => new Promise((ok, ko) => ejs.renderFile(path.join(__dirname, '..', 'views', 'admin', 'elections.ejs'), locaux, (e, h) => (e ? ko(e) : ok(h))));
  const resultats = { total: 7, exprimes: 6, nuls: 1, pourcentageNuls: 14.3, pourcentageExprimes: 85.7, lignes: [{ nom: 'BROU BOKA', voix: 6, pourcentage: 100 }] };
  const base = {
    s: S, ph: 'test', candidats: [], part: { votants: 7, electeurs: 392, taux: 1.8, enLigne: 7, presentiel: 0 }, enAttente: 0, derniers: [], membres: [], representants: [],
    listeEmails: { avec: 15, sans: 377 }, resultats, terminal: false, candidatsVerrouilles: false, votesReels: 0,
    champGmt: () => '', formatGmt: el.formatGmt, plageGmt: el.plageGmt, masquerEmail: el.masquerEmail,
  };
  const h = await rendre(base);
  assert.match(h, /<strong>6<\/strong><span>suffrages exprimés \(85,7 % des bulletins\)/);
  assert.match(h, /<strong>14,3 %<\/strong><span>taux de bulletins nuls \(1 bulletin nul\)/);
  assert.match(h, /Suffrages exprimés<\/th><td><strong>6<\/strong>/);
  const pendantLeVote = await rendre({ ...base, ph: 'ouvert', resultats: null });
  assert.doesNotMatch(pendantLeVote, /taux de bulletins nuls/);
  assert.match(pendantLeVote, /visibles à la clôture du vote/);
  // Adresses e-mail de la liste : import possible hors du vote, jamais pendant
  const IMPORT = 'action="/admin/elections/emails"';
  assert.match(h, /<strong>15<\/strong> électeurs sur 392 ont une adresse/);
  assert.ok(h.includes(IMPORT));
  assert.doesNotMatch(h, /Pièce jointe|effacer-pieces|pièces d’identité jointes/i);
  assert.ok(!pendantLeVote.includes(IMPORT), 'liste figée pendant le vote');
  const closSansVote = await rendre({ ...base, ph: 'clos', votesReels: 0 });
  assert.ok(closSansVote.includes(IMPORT));
  assert.match(closSansVote, /Aucun vote n’a été émis/);
  const un = await rendre({ ...base, listeEmails: { avec: 1, sans: 1 } });
  assert.match(un, /<strong>1<\/strong> électeur sur 2 a une adresse sur la liste ;\s*<strong>1<\/strong> n’en a pas\./);
  const closAvecVotes = await rendre({ ...base, ph: 'clos', votesReels: 3 });
  assert.ok(!closAvecVotes.includes(IMPORT));
});
