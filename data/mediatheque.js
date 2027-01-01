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
// - les parcours de leçon (PUB-LEC) paraissent chacun à sa date, le jour de leur publication sur
//   les réseaux (12 h GMT, comme sur Facebook).
//
// Champs : code, titre, texte, cycle ('0' primaire, '1' 6e-3e, '2' 2nde-Tle, '' sans cycle),
// discipline, cours (cours à acheter, « un cours » si général, '' si aucun), prix (FCFA, abonnement
// annuel), acces ('P' public, 'R' réservé aux élèves-professeurs), duree, publieLe (ISO, facultatif : parution),
// retireLe (ISO, facultatif : retrait, pour une annonce datée qui deviendrait fausse), masque (raison : vidéo
// gardée au catalogue mais jamais affichée).
//
// Consigne de l'utilisateur (1er janvier 2027, relayée par la session E-School) : seules les vidéos
// élaborées pédagogiquement, pas à pas, commentées par une voix (la sienne, ElevenLabs ou toute autre)
// figurent dans la médiathèque. Vidéo sans voix : masquée. Publicités et annonces (commentées, mais pas
// des vidéos pédagogiques pas à pas) : masquées en attendant sa décision. Masquer, jamais effacer.
// Les fichiers vidéo sont dans Vercel Blob (services/mediatheque.js, scripts/mediatheque-envoyer.js) :
// aucune adresse de fichier dans le dépôt, qui est public.

const RUBRIQUES = [
  { prefixe: 'PUB-LEC', titre: 'Leçons filmées' },
  { prefixe: 'CAP', titre: 'Capsules' },
  { prefixe: 'TUT-TP', titre: 'TP pas à pas', intro: 'Les vidéos sont ouvertes à tous. Pour faire le TP toi-même dans le laboratoire virtuel, abonne-toi au cours.' },
  { prefixe: 'PUB-DIS', titre: 'Découvrir une discipline' },
  { prefixe: 'TUT-PLT', titre: 'Utiliser la plateforme' },
  { prefixe: 'PUB-PLT', titre: 'EduWeb en bref' },
  { prefixe: 'ANN', titre: 'Actualités' },
];

const VIDEOS = [
  { code: 'PUB-LEC-01', titre: 'La phrase', texte: 'Une leçon complète, avec la dictée et le laboratoire de langue.', cycle: '1', discipline: 'Français', cours: 'Français 6e', prix: 5000, acces: 'P', duree: '7:03', publieLe: '2027-01-07T12:00:00Z' },
  { code: 'PUB-LEC-02', titre: 'Discover my school', texte: 'Fais visiter ton école en anglais, puis parle au laboratoire de langue.', cycle: '1', discipline: 'Anglais', cours: 'Anglais 5e', prix: 5000, acces: 'P', duree: '3:58', publieLe: '2027-01-23T12:00:00Z' },
  { code: 'PUB-LEC-03', titre: 'Équations et inéquations', texte: 'La méthode pas à pas, et des manipulations GeoGebra.', cycle: '1', discipline: 'Mathématiques', cours: 'Mathématiques 4e', prix: 5000, acces: 'P', duree: '3:54', publieLe: '2027-01-11T12:00:00Z' },
  { code: 'PUB-LEC-04', titre: 'Le conducteur ohmique', texte: 'Vérifie la loi d’Ohm par tes propres mesures.', cycle: '1', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 3e', prix: 5000, acces: 'P', duree: '3:40', publieLe: '2027-01-21T12:00:00Z' },
  { code: 'PUB-LEC-05', titre: 'Im Restaurant', texte: 'Commande ton repas en allemand, dans un maquis d’Abidjan.', cycle: '2', discipline: 'Allemand', cours: 'Allemand 2nde', prix: 10000, acces: 'P', duree: '4:12', publieLe: '2027-01-30T12:00:00Z' },
  { code: 'PUB-LEC-06', titre: 'La mise en réserve des nutriments', texte: 'Un TP virtuel sur la glycémie et le rôle du pancréas.', cycle: '2', discipline: 'SVT', cours: 'SVT 1re A', prix: 10000, acces: 'P', duree: '4:02', publieLe: '2027-01-26T12:00:00Z' },
  { code: 'PUB-LEC-07', titre: 'Vers l’indépendance', texte: 'Mène l’enquête : fruit de la lutte ou des réformes ?', cycle: '2', discipline: 'Histoire-Géographie', cours: 'Histoire-Géographie Terminale', prix: 10000, acces: 'P', duree: '4:11', publieLe: '2027-01-18T12:00:00Z' },
  { code: 'PUB-LEC-08', titre: 'Conscience et mémoire', texte: 'Six philosophes, et « Le journal d’une conscience ».', cycle: '2', discipline: 'Philosophie', cours: 'Philosophie Terminale A', prix: 10000, acces: 'P', duree: '4:08', publieLe: '2027-01-28T12:00:00Z' },
  { code: 'CAP-01', titre: 'Le pendule élastique', texte: 'L’énergie change de forme, pas de valeur.', cycle: '2', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 1re', prix: 10000, acces: 'P', duree: '0:52' },
  { code: 'CAP-02', titre: 'Dosage : pourquoi le pH fait-il un saut ?', texte: 'Une seule goutte suffit.', cycle: '2', discipline: 'Physique-Chimie', cours: 'Physique-Chimie Terminale', prix: 10000, acces: 'P', duree: '0:55' },
  { code: 'CAP-03', titre: 'Harmattan : pourquoi la portière pique ?', texte: 'Le taxi, l’air sec et l’électricité.', cycle: '1', discipline: 'Physique-Chimie', cours: 'Physique-Chimie', prix: 0, acces: 'P', duree: '0:54' },
  { code: 'CAP-04', titre: 'Décanter, filtrer, distiller', texte: 'Retrouver de l’eau pure, en trois gestes.', cycle: '1', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 5e', prix: 5000, acces: 'P', duree: '0:50' },
  { code: 'CAP-05', titre: 'Pourquoi ton ombre s’allonge-t-elle ?', texte: 'Du midi au soir, suis l’ombre d’un poteau.', cycle: '1', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 4e', prix: 5000, acces: 'P', duree: '0:55' },
  { code: 'CAP-06', titre: 'Chaleur et vitesse de réaction', texte: 'Plus vite, mais pas plus de produit.', cycle: '2', discipline: 'Physique-Chimie', cours: 'Physique-Chimie Terminale', prix: 10000, acces: 'P', duree: '0:52' },
  { code: 'CAP-07', titre: 'Assise dans le gbaka, Awa est-elle immobile ?', texte: 'Tout dépend du référentiel.', cycle: '2', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 2nde C', prix: 10000, acces: 'P', duree: '0:54' },
  { code: 'CAP-08', titre: 'Citron, eau, savon : la règle du pH', texte: '« Seuls les acides brûlent » : vrai ou faux ?', cycle: '1', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 3e', prix: 5000, acces: 'P', duree: '1:02' },
  { code: 'CAP-09', titre: 'Du pétrole brut au carburant', texte: 'La tour qui trie les molécules.', cycle: '2', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 1re', prix: 10000, acces: 'P', duree: '0:58' },
  { code: 'PUB-DIS-01', titre: 'Bienvenue en philo', texte: 'Ta première leçon de philosophie, sans peur.', cycle: '2', discipline: 'Philosophie', cours: 'Philosophie Terminale A', prix: 10000, acces: 'P', duree: '1:01', masque: 'publicité : en attente de la décision de l’utilisateur' },
  { code: 'PUB-DIS-02', titre: 'La philo, pas à pas', texte: 'La dissertation, de l’introduction à la conclusion.', cycle: '2', discipline: 'Philosophie', cours: 'Philosophie Terminale A', prix: 10000, acces: 'P', duree: '1:10', masque: 'publicité : en attente de la décision de l’utilisateur' },
  { code: 'PUB-DIS-03', titre: 'Le TP de microscopie au secondaire', texte: 'Règle le microscope virtuel comme au laboratoire.', cycle: '1', discipline: 'SVT', cours: 'SVT', prix: 0, acces: 'P', duree: '1:19', masque: 'publicité : en attente de la décision de l’utilisateur' },
  { code: 'PUB-DIS-04', titre: 'Le TP de microscopie au primaire', texte: 'Je regarde, je tourne la vis, je découvre.', cycle: '0', discipline: 'Sciences', cours: 'Cours du primaire', prix: 0, acces: 'P', duree: '1:15', masque: 'publicité : en attente de la décision de l’utilisateur' },
  { code: 'PUB-PLT-01', titre: 'Le labo dans ta poche', texte: 'Leçons, exercices, devoirs et laboratoires virtuels.', cycle: '', discipline: 'EduWeb', cours: 'un cours', prix: 0, acces: 'P', duree: '2:00', masque: 'publicité : en attente de la décision de l’utilisateur' },
  { code: 'PUB-PLT-02', titre: 'EduWeb Planner', texte: 'L’outil d’organisation des établissements.', cycle: '', discipline: 'EduWeb', cours: '', prix: 0, acces: 'P', duree: '0:55', masque: 'écartée (tri du 1er janvier 2027)' },
  { code: 'TUT-PLT-01', titre: 'S’abonner aux cours', texte: 'Le parcours complet, du panier au paiement.', cycle: '', discipline: 'EduWeb', cours: 'un cours', prix: 0, acces: 'P', duree: '3:03', masque: 'à corriger : un code de coupon de test est lisible vers 1 min 38 s (tri du 1er janvier 2027)' },
  { code: 'TUT-PLT-02', titre: 'Créer son compte selon son statut', texte: 'Élève, enseignant ou inspecteur, en deux minutes.', cycle: '', discipline: 'EduWeb', cours: 'un cours', prix: 0, acces: 'P', duree: '1:54' },
  { code: 'TUT-PLT-03', titre: 'S’inscrire aux Jeux par niveau', texte: 'Choisis ton niveau et participe.', cycle: '', discipline: 'EduWeb', cours: '', prix: 0, acces: 'P', duree: '1:17', cta: 'participer', masque: 'à corriger : narration incrustée et dates des 6 et 9 janvier (tri du 1er janvier 2027)' },
  { code: 'TUT-PLT-04', titre: 'L’atelier : correction par les pairs', texte: 'Pour les élèves-professeurs.', cycle: '', discipline: 'EduWeb', cours: '', prix: 0, acces: 'R', duree: '9:21', masque: 'écartée : réservée aux élèves-professeurs (tri du 1er janvier 2027)' },
  { code: 'TUT-TP-01', titre: 'Le microscope et l’eau potable', texte: 'Le TP du CE1, pas à pas, pour l’enseignant.', cycle: '0', discipline: 'Sciences', cours: 'Cours du CE1', prix: 15000, acces: 'P', duree: '7:27' },
  { code: 'TUT-TP-02', titre: 'Distillation fractionnée de trois corps purs', texte: 'Le TP, geste après geste.', cycle: '2', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 1re', prix: 10000, acces: 'P', duree: '3:56' },
  { code: 'TUT-TP-03', titre: 'De la roche au lingot', texte: 'L’exploitation d’un gisement d’or.', cycle: '2', discipline: 'SVT', cours: 'SVT Terminale D', prix: 10000, acces: 'P', duree: '5:33' },
  { code: 'TUT-TP-04', titre: 'Le dosage pH-métrique', texte: 'Le TP complet, de la burette à la courbe.', cycle: '2', discipline: 'Physique-Chimie', cours: 'Physique-Chimie Terminale', prix: 10000, acces: 'P', duree: '7:39' },
  { code: 'TUT-TP-05', titre: 'Acide chlorhydrique et zinc', texte: 'Un gaz qui s’arrête : mesure son volume.', cycle: '1', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 3e', prix: 5000, acces: 'P', duree: '2:26', masque: 'à corriger : narration incrustée (tri du 1er janvier 2027)' },
  { code: 'TUT-TP-06', titre: 'L’électrolyse de l’eau', texte: 'Deux gaz, un rapport de deux.', cycle: '1', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 3e', prix: 5000, acces: 'P', duree: '2:34', masque: 'à corriger : narration incrustée (tri du 1er janvier 2027)' },
  { code: 'TUT-TP-07', titre: 'Phases de la Lune et éclipses', texte: 'Observe la Lune depuis la Terre.', cycle: '1', discipline: 'Physique-Chimie', cours: 'Physique-Chimie 4e', prix: 5000, acces: 'P', duree: '4:47', masque: 'sans commentaire parlé (vidéo à refaire, consigne du 1er janvier 2027)' },
  { code: 'ANN-01', titre: 'Nos vœux pour 2027', texte: 'Offrez le savoir cette année.', cycle: '', discipline: 'EduWeb', cours: 'un cours', prix: 0, acces: 'P', duree: '0:24', masque: 'écartée (tri du 1er janvier 2027)' },
  // Calendrier des tests et jeux de janvier à juin 2027 (dernier rendez-vous : samedi 5 juin, jusqu'à 23 h 59 GMT)
  { code: 'ANN-02', titre: 'Tests et jeux : le calendrier 2027', texte: 'Les Mercredis de Shaz’ (CE1 à CM2) et #SamediGital (6e à Terminale), de janvier à juin.', cycle: '', discipline: 'EduWeb', cours: '', prix: 0, acces: 'P', duree: '1:29', cta: 'participer', retireLe: '2027-06-06T00:00:00Z', masque: 'écartée (tri du 1er janvier 2027)' },
];

// Vidéo mise en avant en haut de page : la première publiée de cette liste
const A_LA_UNE = ['PUB-LEC-04', 'TUT-TP-02', 'CAP-09'];

// Abonnements annuels élève (E-School EduWeb), pour le calculateur
const TARIFS = { primaire: 15000, cycle1: 5000, cycle2: 10000 };
const ESCHOOL = {
  inscription: 'https://e-school.eduweb.ci/login/signup.php',
  connexion: 'https://e-school.eduweb.ci/login/index.php',
};

module.exports = { RUBRIQUES, VIDEOS, A_LA_UNE, TARIFS, ESCHOOL };
