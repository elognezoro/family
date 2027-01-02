// Médiathèque EduWeb (/mediatheque) : catalogue des vidéos, repris de la maquette validée par
// l'utilisateur le 1er janvier 2027 (Downloads/Mediatheque-Family-MAQUETTE). Les codes sont ceux de
// la vidéothèque privée (TUT-PLT, TUT-TP, PUB-PLT, PUB-DIS, PUB-LEC, CAP, ANN).
//
// Règles de l'utilisateur :
// - les vidéos sont ouvertes à tous (TP filmés compris) ; les TP interactifs restent réservés aux
//   abonnés, sur E-School EduWeb, sans lien direct vers un TP ;
// - l'atelier de correction par les pairs (TUT-PLT-04) est réservé aux élèves-professeurs : sa
//   vidéo n'est jamais publiée ici (carte fermée, sans fichier) ;
// - une vidéo sans fichier en ligne n'apparaît pas (pas de lecteur vide) ;
// - les visites de leçon complète (PUB-LEC) sont visibles dès le 2 janvier 2027, avant leur sortie
//   sur les réseaux (demande de l'utilisateur : elles incitent à l'abonnement). publieLe reste possible
//   pour une vidéo à paraître à une date donnée.
//
// Champs : code, titre, texte, cycle ('0' primaire, '1' 6e-3e, '2' 2nde-Tle, '' sans cycle),
// discipline, cours (cours à acheter, « un cours » si général, '' si aucun), prix (FCFA, abonnement
// annuel), acces ('P' public, 'R' réservé aux élèves-professeurs), duree, eschool (cours E-School EduWeb du bouton
// « Abonne-toi » : numéro du cours, ou [[série, numéro], …] quand la vidéo sert à plusieurs séries ; sans lui, le bouton
// mène à la création de compte), vignetteV (version de la vignette,
// à augmenter quand on la remplace, puis relancer node scripts/mediatheque-vignettes-apercu.js), publieLe (ISO, facultatif : parution),
// retireLe (ISO, facultatif : retrait, pour une annonce datée qui deviendrait fausse), masque (raison : vidéo
// gardée au catalogue mais jamais affichée).
//
// Consigne de l'utilisateur (1er janvier 2027) : seules les vidéos élaborées pédagogiquement, pas à pas,
// commentées par une voix (la sienne, ElevenLabs ou toute autre) figurent dans la médiathèque. Les vidéos
// non conformes ont été supprimées de la médiathèque (fiche et fichier) le 1er janvier 2027, à sa demande :
// TUT-PLT-01, TUT-PLT-03, TUT-PLT-04, TUT-TP-05, TUT-TP-06, TUT-TP-07 (les vidéos à refaire reviennent
// dans leur nouvelle version, validée par l'utilisateur : TUT-TP-05, TUT-PLT-03, TUT-PLT-01, TUT-TP-06 et TUT-TP-07 le 1er janvier 2027), PUB-PLT-01, PUB-PLT-02, PUB-DIS-01 à 04, ANN-01. La vidéo des jeux (ANN-02)
// est gardée à sa demande. Les fichiers du PC et du Drive ne sont pas concernés.
// Exception décidée par l'utilisateur le 2 janvier 2027 (« Oui, remets-les ») : PUB-DIS-02 (dissertation de philo) et
// PUB-DIS-04 (microscope au primaire), vidéos courtes commentées par une voix, reviennent dans « Découvrir une discipline ».
// Les fichiers vidéo sont dans Vercel Blob (services/mediatheque.js, scripts/mediatheque-envoyer.js) :
// aucune adresse de fichier dans le dépôt, qui est public.

// « Actualités » en tête (demande de l'utilisateur, 1er janvier 2027). slug : adresse de partage de la
// rubrique (/mediatheque/<slug>), à ne jamais changer une fois publiée (liens déjà partagés) ; anciens :
// adresses annoncées avant un changement de nom, menées (301) à la nouvelle.
const RUBRIQUES = [
  { prefixe: 'ANN', slug: 'actualites', titre: 'Actualités' },
  // Nom choisi par l'utilisateur le 2 janvier 2027 (d'abord « Leçons filmées », jamais visible)
  // Classée en deux grandes catégories, puis par niveau (demande de l'utilisateur, 2 janvier 2027) : classer
  { prefixe: 'PUB-LEC', slug: 'visite-une-lecon-complete', anciens: ['lecons-filmees'], titre: 'Visite une leçon complète', classer: true },
  { prefixe: 'CAP', slug: 'capsules', titre: 'Capsules' },
  { prefixe: 'TUT-TP', slug: 'tp-pas-a-pas', titre: 'TP pas à pas', intro: 'Les vidéos sont ouvertes à tous. Pour faire le TP toi-même dans le laboratoire virtuel, abonne-toi au cours.' },
  { prefixe: 'PUB-DIS', slug: 'decouvrir-une-discipline', titre: 'Découvrir une discipline' },
  { prefixe: 'TUT-PLT', slug: 'utiliser-la-plateforme', titre: 'Utiliser la plateforme' },
  { prefixe: 'PUB-PLT', slug: 'eduweb-en-bref', titre: 'EduWeb en bref' },
];

const VIDEOS = [
  { code: 'PUB-LEC-01', titre: 'La phrase', texte: 'Une leçon complète, avec la dictée et le laboratoire de langue.', cycle: '1', discipline: 'Français', cours: 'Français 6e', prix: 5000, acces: 'P', duree: '7:03', eschool: 204, niveau: '6e' },
  { code: 'PUB-LEC-02', titre: 'Discover my school', texte: 'Fais visiter ton école en anglais, puis parle au laboratoire de langue.', cycle: '1', discipline: 'Anglais', cours: 'Anglais 5e', prix: 5000, acces: 'P', duree: '3:58', eschool: 180, niveau: '5e' },
  { code: 'PUB-LEC-03', titre: 'Équations et inéquations', texte: 'La méthode pas à pas, et des manipulations GeoGebra.', cycle: '1', discipline: 'Mathématiques', cours: 'Mathématiques 4e', prix: 5000, acces: 'P', duree: '3:54', eschool: 162, niveau: '4e' },
  { code: 'PUB-LEC-04', titre: 'Le conducteur ohmique', texte: 'Vérifie la loi d’Ohm par tes propres mesures.', cycle: '1', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 3e', prix: 5000, acces: 'P', duree: '3:40', eschool: 157, niveau: '3e' },
  { code: 'PUB-LEC-05', titre: 'Im Restaurant', texte: 'Commande ton repas en allemand, dans un maquis d’Abidjan.', cycle: '2', discipline: 'Allemand', cours: 'Allemand 2nde', prix: 10000, acces: 'P', duree: '4:12', eschool: 220, niveau: '2nde' },
  { code: 'PUB-LEC-06', titre: 'La mise en réserve des nutriments', texte: 'Un TP virtuel sur la glycémie et le rôle du pancréas.', cycle: '2', discipline: 'SVT', cours: 'SVT 1re A', prix: 10000, acces: 'P', duree: '4:02', eschool: 175, niveau: '1re' },
  { code: 'PUB-LEC-07', titre: 'Vers l’indépendance', texte: 'Mène l’enquête : fruit de la lutte ou des réformes ?', cycle: '2', discipline: 'Histoire-Géographie', cours: 'Histoire-Géographie Terminale', prix: 10000, acces: 'P', duree: '4:11', eschool: 131, niveau: 'Terminale' },
  { code: 'PUB-LEC-08', titre: 'Conscience et mémoire', texte: 'Six philosophes, et « Le journal d’une conscience ».', cycle: '2', discipline: 'Philosophie', cours: 'Philosophie Terminale A', prix: 10000, acces: 'P', duree: '4:08', eschool: 215, niveau: 'Terminale' },
  // Demandée par l'utilisateur le 2 janvier 2027 (session « Capsule vidéo publicitaire »), film validé et déposé sur Drive
  { code: 'PUB-LEC-09', titre: 'Progrès et bonheur', texte: 'Ton grand-père vivait sans téléphone : était-il moins heureux que toi ? Avec l’atelier « L’enquête sur le bonheur ».', cycle: '2', discipline: 'Philosophie', cours: 'Philosophie Terminale C, D, E', prix: 10000, acces: 'P', duree: '4:07', eschool: 216, niveau: 'Terminale' },
  { code: 'CAP-01', titre: 'Le pendule élastique', texte: 'L’énergie change de forme, pas de valeur.', cycle: '2', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 1re', prix: 10000, acces: 'P', duree: '0:52', eschool: [['1re A', 145], ['1re C', 146], ['1re D', 147]] },
  { code: 'CAP-02', titre: 'Dosage : pourquoi le pH fait-il un saut ?', texte: 'Une seule goutte suffit.', cycle: '2', discipline: 'Physique-Chimie', cours: 'Physique-Chimie Terminale', prix: 10000, acces: 'P', duree: '0:55', eschool: [['Terminale C', 158], ['Terminale D', 159]] },
  { code: 'CAP-03', titre: 'Harmattan : pourquoi la portière pique ?', texte: 'Le taxi, l’air sec et l’électricité.', cycle: '2', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 1re C et D', prix: 10000, acces: 'P', duree: '0:54', eschool: [['1re C', 146], ['1re D', 147]] },
  { code: 'CAP-04', titre: 'Décanter, filtrer, distiller', texte: 'Retrouver de l’eau pure, en trois gestes.', cycle: '1', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 5e', prix: 5000, acces: 'P', duree: '0:50', eschool: 148 },
  { code: 'CAP-05', titre: 'Pourquoi ton ombre s’allonge-t-elle ?', texte: 'Du midi au soir, suis l’ombre d’un poteau.', cycle: '1', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 4e', prix: 5000, acces: 'P', duree: '0:55', eschool: 152 },
  { code: 'CAP-06', titre: 'Chaleur et vitesse de réaction', texte: 'Plus vite, mais pas plus de produit.', cycle: '2', discipline: 'Physique-Chimie', cours: 'Physique-Chimie Terminale', prix: 10000, acces: 'P', duree: '0:52', eschool: [['Terminale C', 158], ['Terminale D', 159]] },
  { code: 'CAP-07', titre: 'Assise dans le gbaka, Awa est-elle immobile ?', texte: 'Tout dépend du référentiel.', cycle: '2', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 2nde C', prix: 10000, acces: 'P', duree: '0:54', eschool: 144 },
  { code: 'CAP-08', titre: 'Citron, eau, savon : la règle du pH', texte: '« Seuls les acides brûlent » : vrai ou faux ?', cycle: '1', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 3e', prix: 5000, acces: 'P', duree: '1:02', eschool: 157 },
  { code: 'CAP-09', titre: 'Du pétrole brut au carburant', texte: 'La tour qui trie les molécules.', cycle: '2', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 1re', prix: 10000, acces: 'P', duree: '0:58', eschool: [['1re A', 145], ['1re C', 146], ['1re D', 147]] },
  // Rubrique « Découvrir une discipline » : exception de l'utilisateur du 2 janvier 2027 (voir plus haut)
  { code: 'PUB-DIS-02', titre: 'La dissertation de philo, pas à pas (Tle A)', texte: 'De l’introduction à la conclusion : la leçon, les exercices expliqués et l’atelier de dissertation.', cycle: '2', discipline: 'Philosophie', cours: 'Philosophie Terminale A', prix: 10000, acces: 'P', duree: '1:10', eschool: 215 },
  { code: 'PUB-DIS-04', titre: 'Le microscope au primaire, du CE1 au CM2', texte: '13 TP d’Éveil au milieu du CE1 au CM2, de 2 à 4 dans le cours de chaque classe, sur un téléphone, une tablette ou un ordinateur.', cycle: '0', discipline: 'Sciences', cours: 'Cours de ta classe, du CE1 au CM2', prix: 15000, acces: 'P', duree: '1:15' },
  // Nouvelle version (voix de l'auteur, aucun code à l'écran), validée par l'utilisateur le 1er janvier 2027
  { code: 'TUT-PLT-01', titre: 'S’abonner aux cours', texte: 'Le parcours complet, du panier au paiement.', cycle: '', discipline: 'EduWeb', cours: 'un cours', prix: 0, acces: 'P', duree: '3:12' },
  { code: 'TUT-PLT-02', titre: 'Créer son compte selon son statut', texte: 'Élève, enseignant ou inspecteur, en deux minutes.', cycle: '', discipline: 'EduWeb', cours: 'un cours', prix: 0, acces: 'P', duree: '1:54' },
  // Nouvelle version (voix ElevenLabs, aucune date à l'écran), validée par l'utilisateur le 1er janvier 2027
  { code: 'TUT-PLT-03', titre: 'S’inscrire aux Jeux par niveau', texte: 'Choisis ton niveau et participe.', cycle: '', discipline: 'EduWeb', cours: '', prix: 0, acces: 'P', duree: '1:30', cta: 'participer' },
  { code: 'TUT-TP-01', titre: 'Le microscope et l’eau potable', texte: 'Le TP du CE1, pas à pas, pour l’enseignant.', cycle: '0', discipline: 'Sciences', cours: 'Cours du CE1', prix: 15000, acces: 'P', duree: '7:27', eschool: 5 },
  { code: 'TUT-TP-02', titre: 'Distillation fractionnée de trois corps purs', texte: 'Le TP, geste après geste.', cycle: '2', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 1re', prix: 10000, acces: 'P', duree: '3:56', eschool: [['1re A', 145], ['1re C', 146], ['1re D', 147]] },
  { code: 'TUT-TP-03', titre: 'De la roche au lingot', texte: 'L’exploitation d’un gisement d’or.', cycle: '2', discipline: 'SVT', cours: 'SVT Terminale D', prix: 10000, acces: 'P', duree: '5:33', eschool: 51 },
  { code: 'TUT-TP-04', titre: 'Le dosage pH-métrique', texte: 'Le TP complet, de la burette à la courbe.', cycle: '2', discipline: 'Physique-Chimie', cours: 'Physique-Chimie Terminale', prix: 10000, acces: 'P', duree: '7:39', eschool: [['Terminale C', 158], ['Terminale D', 159]] },
  // Nouvelle version (voix de l'auteur), validée par l'utilisateur le 1er janvier 2027
  { code: 'TUT-TP-05', titre: 'Acide chlorhydrique et zinc', texte: 'Un gaz qui s’arrête : mesure son volume.', cycle: '1', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 3e', prix: 5000, acces: 'P', duree: '2:55', eschool: 157 },
  // Nouvelles versions validées par l'utilisateur le 1er janvier 2027 (Lune : phases corrigées ;
  // Électrolyse : version 4 — montage objet par objet, bûchette et flamme, détonation audible ; vignette 3)
  { code: 'TUT-TP-06', titre: 'L’électrolyse de l’eau', texte: 'Deux gaz, un rapport de deux.', cycle: '1', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 3e', prix: 5000, acces: 'P', duree: '2:55', eschool: 157, vignetteV: 3 },
  { code: 'TUT-TP-07', titre: 'Phases de la Lune et éclipses', texte: 'Observe la Lune depuis la Terre.', cycle: '1', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 4e', prix: 5000, acces: 'P', duree: '4:40', eschool: 152 },
  // Gardée à la demande de l'utilisateur (« La vidéo des jeux de janvier est importante. La garder. »).
  // Calendrier des tests et jeux de janvier à juin 2027 (dernier rendez-vous : samedi 5 juin, jusqu'à 23 h 59 GMT)
  { code: 'ANN-02', titre: 'Tests et jeux : le calendrier 2027', texte: 'Les Mercredis de Shaz’ (CE1 à CM2) et #SamediGital (6e à Terminale), de janvier à juin.', cycle: '', discipline: 'EduWeb', cours: '', prix: 0, acces: 'P', duree: '1:29', cta: 'participer', retireLe: '2027-06-06T00:00:00Z' },
];

// Rubriques à classer (classer: true) : grandes catégories, d'après la discipline, puis niveau (champ niveau
// de la vidéo), dans cet ordre. Une vidéo hors de ces listes va dans « Autres » (jamais perdue).
const FAMILLES = [
  { titre: 'Littéraire', disciplines: ['Français', 'Anglais', 'Allemand', 'Espagnol', 'Histoire-Géographie', 'Philosophie'] },
  { titre: 'Scientifique', disciplines: ['Mathématiques', 'Physique-Chimie', 'SVT'] },
];
const NIVEAUX = ['6e', '5e', '4e', '3e', '2nde', '1re', 'Terminale'];

// Vidéo mise en avant en haut de page : la première publiée de cette liste
const A_LA_UNE = ['PUB-LEC-04', 'TUT-TP-02', 'CAP-09'];

// Abonnements annuels élève (E-School EduWeb), pour le calculateur
// Abonnement annuel, par discipline et par niveau (tarifs fixés par l'utilisateur le 12 décembre 2026) : élève ;
// enseignant (l'Encadreur d'APFC suit le parcours de l'enseignant, aux mêmes tarifs que les enseignants du secondaire :
// rappel de l'utilisateur du 2 janvier 2027) ; primaire : un seul
// tarif par classe, pour tous
const TARIFS = { primaire: 15000, cycle1: 5000, cycle2: 10000, enseignant: { cycle1: 15000, cycle2: 20000 } };
// Boutons « Abonne-toi » vers le cours de chaque vidéo (demande de la session hub E-School, acceptée par l'utilisateur
// le 2 janvier 2027 : « Oui, prépare-les »). Numéros lus le 2 janvier 2027 sur la liste publique des cours « (2026) ».
// Cours du CE1 : n° 5, confirmé le 2 janvier 2027 par le hub (relevés du Primaire). CAP-03 (Harmattan) : rattachée par
// l'utilisateur aux premières leçons d'électrostatique, « Champ électrostatique » en 1re C et 1re D (pas en 1re A),
// relayé par le hub le 2 janvier 2027. Sans numéro (« un cours »), le bouton reste sur l'inscription.
const ESCHOOL = {
  inscription: 'https://e-school.eduweb.ci/login/signup.php',
  connexion: 'https://e-school.eduweb.ci/login/index.php',
  cours: 'https://e-school.eduweb.ci/enrol/index.php?id=',
};

module.exports = { RUBRIQUES, VIDEOS, FAMILLES, NIVEAUX, A_LA_UNE, TARIFS, ESCHOOL };
