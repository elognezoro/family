// Médiathèque EduWeb (/mediatheque) : vidéos ouvertes à tous, qui conduisent vers l'abonnement
// annuel aux cours d'E-School EduWeb (création de compte, puis choix d'un ou plusieurs cours).
const express = require('express');
const router = express.Router();
const prisma = require('../data/prisma-store');
const data = require('../data/mediatheque');
const mt = require('../services/mediatheque');
const APP = require('../config/app');

// Page de la médiathèque. Même page pour chaque adresse de partage (demande de l'utilisateur,
// 1er janvier 2027) : /mediatheque, /mediatheque/<rubrique> (rubrique choisie) et
// /mediatheque/video/<code>-<titre> (la vidéo s'ouvre), chacune avec son aperçu de lien.
// Nom de la rubrique « Visite une leçon complète » repris partout, liens partagés compris (demande de l'utilisateur, 2 janvier 2027)
const TITRE = 'Médiathèque — visites de leçon complète, capsules et TP · EduWeb';
// Base des liens partagés : family.eduweb.ci (config/app.js), même depuis l'adresse …vercel.app de
// l'application installée ; sur un déploiement d'aperçu Vercel, l'adresse de l'aperçu, pour que son
// lien montre son propre aperçu (vignette, titre) avant la publication.
const baseLiens = (req) => (process.env.VERCEL_ENV === 'preview' && /\.vercel\.app$/i.test(req.hostname || '')
  ? `${req.protocol}://${req.get('host')}` : APP.baseUrl(req));

// Robots des applications de partage : ils lisent les balises de l'aperçu et abandonnent la vignette
// si la page tarde (WhatsApp la prépare depuis le téléphone qui partage, avec un délai court).
// Jetons des robots seulement, jamais ceux des navigateurs intégrés aux applications (Snapchat, Pinterest,
// Facebook, Instagram…), dont les visiteurs doivent recevoir la vraie page et son lecteur.
// WhatsApp/… : WhatsApp, et Signal qui se présente ainsi ; facebookexternalhit : Facebook, Instagram,
// Messenger et iMessage ; GoogleMessages : SMS/RCS d'Android ; MicrosoftPreview, SkypeUriPreview :
// Teams, Outlook, Skype ; Snap URL Preview : Snapchat ; Pinterest/0. : Pinterest ; Cardyb : Bluesky ;
// Mastodon avant 4.3 « http.rb/… (Mastodon/…) », depuis « Mastodon/… (http.rb/…) ».
const ROBOT_APERCU = /^WhatsApp\/|facebookexternalhit|facebookcatalog|\bFacebot\b|Twitterbot|TelegramBot|LinkedInBot|Slackbot|Discordbot|SkypeUriPreview|MicrosoftPreview|GoogleMessages|Google Web Preview|Pinterestbot|^Pinterest\/0\.|Snap URL Preview|redditbot|Embedly|Iframely|vkShare|\(Mastodon\/|^Mastodon\/[\d.]+ \(http\.rb\/|Cardyb/i;
const estRobotApercu = (req) => ROBOT_APERCU.test(req.get('user-agent') || '') && !('lecteur' in req.query);
const titreDe = (video, rubrique) => video ? `${video.titre} — Médiathèque EduWeb` : rubrique ? `${rubrique.titre} — Médiathèque EduWeb` : TITRE;

async function afficher(req, res, demande) {
  const maintenant = new Date();
  // Robot d'aperçu : balises tout de suite, d'après le catalogue seul (ni base, ni stockage).
  // Jamais gardée par le cache de Vercel (private) : les visiteurs reçoivent toujours la vraie page.
  res.vary('User-Agent'); // réponse différente pour les robots d'aperçu
  // « ?lecteur » : la vraie page, même pour un robot (lien « Regarder » de la page d'aperçu)
  if (estRobotApercu(req)) {
    // Liste du stockage déjà en mémoire (jamais attendue) : l'aperçu montre les mêmes vidéos que la page
    const a = mt.apercuCatalogue(baseLiens(req), demande, maintenant, await mt.medias({ attendre: false }));
    if (!a) return false;
    if (a.rediriger) {
      res.set('Cache-Control', a.statut === 301 ? 'public, max-age=3600' : 'no-store');
      res.redirect(a.statut, a.rediriger);
      return true;
    }
    res.set('Cache-Control', 'private, no-cache');
    res.render('mediatheque-apercu', { layout: false, title: titreDe(a.video, a.rubrique), partage: a.partage });
    return true;
  }
  // Adresse inconnue ou vidéo non parue : réponse tout de suite, sans lire la base ni le stockage
  const d = mt.avantLecture(demande, maintenant);
  let choix = d !== undefined ? d : await (async () => {
    const [lesMedias, compteurs] = await Promise.all([mt.medias(), mt.vues(prisma)]);
    const liste = mt.visibles(maintenant, lesMedias).map((v) => ({ ...v, vues: compteurs[v.code] || 0 }));
    const c = mt.cible(liste, demande, maintenant);
    return c && { ...c, liste };
  })();
  if (!choix) return false; // rubrique inconnue : 404
  // Vidéo parue mais fichier absent de la liste du stockage : aperçu d'après le catalogue (le lien
  // partagé garde sa vignette), et adresse courte menée à l'adresse complète, comme pour un robot
  const secours = choix.indisponible ? mt.apercuCatalogue(baseLiens(req), demande, maintenant) : null;
  if (secours && secours.rediriger) choix = secours;
  if (choix.rediriger) {
    // Ancienne adresse d'une vidéo (titre changé) : 301, gardée une heure seulement par le navigateur
    res.set('Cache-Control', choix.statut === 301 ? 'public, max-age=3600' : 'no-store');
    res.redirect(choix.statut, choix.rediriger);
    return true;
  }
  const { video, rubrique, liste } = choix;
  // L'adresse partagée est gardée : « momentanément indisponible »
  if (choix.indisponible) res.status(503).set('Cache-Control', 'no-store');
  const base = baseLiens(req);
  // Données du lecteur et des filtres : seulement les vidéos visibles (jamais de fichier réservé)
  const lecteur = liste.map((v) => ({
    c: v.code, t: v.titre, p: v.texte, y: v.cycle, d: v.discipline, co: v.cours, px: v.prix,
    a: v.acces, h: v.h, v: v.v, m: v.duree, cta: v.cta || '', n: v.vues, u: v.adresse, i: v.vignette,
  }));
  const rubs = mt.rubriques(liste), une = mt.aLaUne(liste);
  res.render('mediatheque', {
    title: secours ? titreDe(secours.video, secours.rubrique) : titreDe(video, rubrique),
    bodyClass: 'page-mediatheque',
    partage: secours ? secours.partage : mt.partage(base, { video, rubrique, liste, une }),
    baseLiens: base,
    indisponible: choix.indisponible || '',
    rubriques: rubs,
    une,
    disciplines: mt.disciplines(liste),
    nombre: rubrique ? rubs.find((r) => r.prefixe === rubrique.prefixe).videos.length : liste.length,
    rubActive: rubrique ? rubrique.prefixe : '',
    videoActive: video ? video.code : '',
    titrePage: TITRE,
    lecteur: JSON.stringify(lecteur).replace(/</g, '\\u003c'),
    tarifs: data.TARIFS,
    eschool: data.ESCHOOL,
    fcfa: mt.fcfa,
    libelleVues: mt.libelleVues,
  });
  return true;
}

router.get('/', async (req, res) => { await afficher(req, res, {}); });

// La vignette JPEG des aperçus (/mediatheque/vignette/…) est servie avant la session :
// routes/mediatheque-vignette.js

router.get('/video/:ref', async (req, res, next) => {
  if (!(await afficher(req, res, { ref: req.params.ref }))) next();
});

router.get('/:rub', async (req, res, next) => {
  if (!(await afficher(req, res, { rub: req.params.rub }))) next();
});

// Adresse mal encodée (« % » isolé) : page introuvable, pas « erreur serveur »
router.use((err, req, res, next) => next(err instanceof URIError ? undefined : err));

// Compteur de visionnage : appelé par la page quand une lecture a vraiment commencé
// Réponses : 204 vue comptée (détaillée pour les statistiques si la table existe, sous l'identifiant choisi par la page), 202 non comptée
router.post('/vue', async (req, res) => {
  const b = req.body || {};
  const code = String(b.code || '').slice(0, 20);
  let compte = false;
  try {
    // Catalogue seul : le compteur n'attend jamais le stockage
    compte = await mt.compterVue(prisma, { code, ip: req.ip, navigateur: String(b.n || '').slice(0, 40) });
  } catch (e) {
    console.warn('[mediatheque] vue non comptée :', e.message);
  }
  if (!compte) return res.status(202).end();
  // Détail de la vue (statistiques des administrateurs) : ni adresse IP, ni identifiant du navigateur, ni nom
  await mt.enregistrerVue(prisma, {
    id: String(b.v || '').slice(0, 40), code, format: String(b.f || ''), source: String(b.s || ''), indice: String(b.a || ''), pays: req.get('x-vercel-ip-country'),
    ua: req.get('user-agent'), utilisateur: req.session && req.session.user,
  });
  return res.status(204).end();
});

// Temps regardé d'une vue détaillée (statistiques) : envoyé pendant la lecture, à la pause et à la fermeture
router.post('/vue/duree', async (req, res) => {
  const b = req.body || {};
  await mt.noterDuree(prisma, { id: String(b.id || '').slice(0, 40), secondes: b.s, couvert: b.p });
  res.status(204).end();
});

module.exports = router;
