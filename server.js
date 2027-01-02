require('dotenv').config();

const path = require('path');
const fs = require('fs');
const express = require('express');
require('express-async-errors'); // les rejets async dans les routes vont au gestionnaire d'erreurs (pas de crash)
const cookieSession = require('cookie-session');
const expressLayouts = require('express-ejs-layouts');

const APP = require('./config/app');
const { icon } = require('./config/icons');
const i18n = require('./config/i18n');
const { groups: countryGroups } = require('./data/countries');
const geoService = require('./data/geo-service');
const prisma = require('./data/prisma-store');
const { photoSrc } = require('./services/photo');

const app = express();
const PORT = process.env.PORT || 3000;

// Filet de sécurité : une promesse rejetée (ex. coupure base) ne doit jamais arrêter le serveur.
process.on('unhandledRejection', (err) => console.error('[unhandledRejection]', (err && err.message) || err));

// ─── Vues ───
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(expressLayouts);
app.set('layout', 'layouts/main');

// ─── Body parsers ───
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// ─── Protection des contenus : droits réservés sur chaque réponse, fichiers statiques compris ───
app.use(require('./routes/protection-contenus'));

// ─── Statique ───
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
// Photos de profil en base64 → vraies images en cache (avant la session : pas de cookie)
app.use('/users', require('./routes/photos'));
// Vignettes JPEG des aperçus de liens de la médiathèque (avant la session : pas de cookie, cache Vercel)
app.use('/mediatheque/vignette', require('./routes/mediatheque-vignette'));

// ─── Version des assets (paramètre ?v= des CSS/JS) : empreinte du contenu ───
// Mémorisée par instance en production ; recalculée à chaque appel en
// développement pour suivre les modifications sans redémarrer.
const crypto = require('crypto');
const _versionsAssets = new Map();
const memoriserVersions = !!process.env.VERCEL || process.env.NODE_ENV === 'production';
function versionAsset(rel) {
  if (memoriserVersions && _versionsAssets.has(rel)) return _versionsAssets.get(rel);
  let v = '1';
  try { v = crypto.createHash('md5').update(fs.readFileSync(path.join(__dirname, 'public', rel))).digest('hex').slice(0, 10); }
  catch (e) { /* fichier absent : version fixe */ }
  if (memoriserVersions) _versionsAssets.set(rel, v);
  return v;
}

// ─── Sessions (cookie signé — compatible serverless / Vercel) ───
const isHttps = (process.env.BASE_URL || '').startsWith('https');
app.set('trust proxy', 1);
app.use(
  cookieSession({
    name: 'eduweb_session',
    secret: process.env.SESSION_SECRET || 'eduweb_dev_secret',
    maxAge: 1000 * 60 * 60 * 24, // 24h par défaut (modifiable par « Me maintenir connecté »)
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
  })
);

// ─── Variables locales globales pour les vues ───
app.use((req, res, next) => {
  res.locals.APP = APP;
  res.locals.icon = icon;
  res.locals.currentUser = req.session.user || null;
  res.locals.currentPath = req.path;
  res.locals.countryGroups = countryGroups;
  res.locals.dialCodes = geoService.dialCodes();
  // ─── Langue de lecture (i18n) ───
  const lang = (req.session && i18n.isValid(req.session.lang)) ? req.session.lang : 'fr';
  res.locals.lang = lang;
  res.locals.dir = i18n.dirFor(lang);
  res.locals.LANGUAGES = i18n.LANGUAGES;
  res.locals.t = (key) => i18n.t(lang, key);
  // Anti-cache des assets : version = empreinte du CONTENU du fichier (la date
  // de modification est identique pour tous les fichiers et tous les déploiements
  // sur Vercel, ce qui laissait les navigateurs sur d'anciens CSS/JS)
  res.locals.v = versionAsset;
  // Photos de profil : jamais d'URI base64 dans le HTML (voir services/photo.js)
  res.locals.photoSrc = photoSrc;
  // Flash via query params
  res.locals.mt = req.query.mt || null;
  res.locals.mm = req.query.mm || null;
  // Valeurs par défaut surchargeables par chaque vue
  res.locals.title = 'EduWeb — Family & Coaching';
  res.locals.bodyClass = '';
  res.locals.hideChrome = false;
  next();
});

// ─── Rafraîchit l'utilisateur connecté depuis la base (rôle, permissions, photo)
//      pour que les changements soient immédiats — sans alourdir le cookie. ───
app.use(async (req, res, next) => {
  res.locals.currentUserPhoto = null;
  res.locals.unreadCount = 0;
  if (req.session && req.session.user) {
    try {
      const u = await prisma.user.findUnique({
        where: { id: req.session.user.id },
        select: { photo: true, role: true, status: true, isSuperAdmin: true, permissions: true, name: true },
      });
      if (!u) { req.session = null; return res.redirect('/'); }
      if (u.status === 'suspended') {
        req.session = null;
        return res.redirect('/auth/login?mt=error&mm=' + encodeURIComponent('Votre compte a été suspendu.'));
      }
      req.session.user.role = u.role;
      req.session.user.isSuperAdmin = u.isSuperAdmin;
      req.session.user.permissions = u.permissions;
      req.session.user.name = u.name;
      res.locals.currentUser = req.session.user;
      res.locals.currentUserPhoto = photoSrc(req.session.user.id, u.photo, 96);
      res.locals.unreadCount = await prisma.message.count({ where: { recipientId: req.session.user.id, read: false } });
    } catch (e) { /* non bloquant */ }
  }
  next();
});

// ─── Compteur de visites (une fois par session/visiteur) ───
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.session.seen && !req.path.startsWith('/api') && req.accepts('html')) {
    req.session.seen = true;
    prisma.siteStat
      .upsert({ where: { id: 'site' }, create: { id: 'site', visits: 1 }, update: { visits: { increment: 1 } } })
      .catch(() => { /* non bloquant */ });
  }
  next();
});

// ─── Routes ───
// Taux du modèle économique coaching configurés par l'admin (cache 60 s,
// non bloquant : tant que la migration n'est pas passée, les valeurs
// historiques de config/app.js restent en vigueur)
const ecoCoaching = require('./services/eco-coaching');
app.use((req, res, next) => { ecoCoaching.rafraichir().catch(() => {}); next(); });

app.use('/', require('./routes/index'));
app.use('/auth', require('./routes/auth'));
app.use('/parent', require('./routes/parent'));
app.use('/coach', require('./routes/coach'));
app.use('/commercial', require('./routes/commercial'));
app.use('/candidat', require('./routes/candidat'));
app.use('/admin/competitions', require('./routes/admin-competitions'));
app.use('/admin/elections', require('./routes/admin-elections'));
app.use('/admin', require('./routes/admin'));
app.use('/messages', require('./routes/messages'));
app.use('/guides', require('./routes/guides'));
app.use('/formation', require('./routes/formation'));
app.use('/loterie', require('./routes/loterie'));
app.use('/ouvrages', require('./routes/ouvrages'));
app.use('/chansons', require('./routes/chansons'));
app.use('/ressources', require('./routes/ressources'));
app.use('/mediatheque', require('./routes/mediatheque'));
app.use('/competitions', require('./routes/competitions'));
app.use('/dons', require('./routes/dons'));
app.use('/elections', require('./routes/elections'));
app.use('/api', require('./routes/api'));

// ─── 404 ───
app.use((req, res) => {
  res.status(404).render('error', {
    title: 'Page introuvable',
    code: 404,
    message: "La page que vous cherchez n'existe pas.",
  });
});

// ─── Gestion d'erreurs ───
app.use((err, req, res, next) => {
  const msg = (err && err.message) || '';
  // Base de données indisponible (Neon en veille, connexion coupée…) : message clair, pas de plantage.
  const dbDown = !!((err && err.code && /^P1/.test(err.code))
    || /database server|reach database|ECONNRESET|connection.*(closed|reset)/i.test(msg));
  if (res.headersSent) return next(err);
  if (dbDown) {
    console.warn('[db] indisponible :', msg.split('\n')[0]);
    return res.status(503).render('error', {
      title: 'Service momentanément indisponible',
      code: 503,
      message: 'La base de données est temporairement indisponible. Merci de réessayer dans un instant.',
    });
  }
  console.error('[error]', err);
  res.status(500).render('error', {
    title: 'Erreur serveur',
    code: 500,
    message: process.env.NODE_ENV === 'development' ? msg : 'Une erreur est survenue.',
  });
});

// En local : on démarre le serveur. Sur Vercel (serverless) : on exporte l'app.
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`\n  ✦ EduWeb démarré sur ${process.env.BASE_URL || `http://localhost:${PORT}`}\n`);
  });
  // Purge des pièces jointes expirées (Vercel utilise un Cron ; en local on planifie ici,
  // toutes les heures — runScheduledPurge respecte l'heure configurée par le super-admin).
  const maintenance = require('./services/maintenance');
  maintenance.runScheduledPurge(false).catch(() => {});
  setInterval(() => { maintenance.runScheduledPurge(false).catch(() => {}); }, 60 * 60 * 1000);
}

module.exports = app;
