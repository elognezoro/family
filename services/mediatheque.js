// Médiathèque EduWeb : ce qui est visible à un instant donné (voir data/mediatheque.js).
// Rien n'est envoyé au navigateur pour une vidéo pas encore parue, sans fichier, ou réservée :
// ni carte, ni adresse de fichier.
//
// Les fichiers vidéo sont dans Vercel Blob, sous eduweb/mediatheque/<CODE>_<H|V>-<suffixe aléatoire>.mp4
// (scripts/mediatheque-envoyer.js). Leurs adresses ne sont écrites nulle part dans le dépôt (public) :
// le serveur les retrouve par la liste du stockage, qui exige le jeton, et ne les donne qu'une fois
// la vidéo parue. Une vidéo programmée (publieLe) reste ainsi introuvable avant sa date.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const data = require('../data/mediatheque');

const PREFIXE_BLOB = 'eduweb/mediatheque/';
const DUREE_CACHE = 10 * 60 * 1000;
let cache = { le: 0, medias: null };

// { CODE: { H: url, V: url } } d'après la liste du stockage (le fichier le plus récent l'emporte)
function lireListe(blobs) {
  const medias = {}, dates = {};
  for (const b of blobs) {
    const m = /^eduweb\/mediatheque\/([A-Z]+(?:-[A-Z]+)?-\d{2})_([HV])[-.]/.exec(b.pathname || '');
    if (!m) continue;
    const cle = m[1] + '_' + m[2], le = new Date(b.uploadedAt || 0).getTime();
    if (dates[cle] && dates[cle] >= le) continue;
    dates[cle] = le;
    (medias[m[1]] = medias[m[1]] || {})[m[2]] = b.url;
  }
  return medias;
}

// Liste du stockage, bornée à 5 s : le client Blob réessaie longtemps en cas de panne (jusqu'à
// ~17 min), ce que ni la page ni le compteur ne doivent attendre.
async function listerStockage() {
  const { list } = require('@vercel/blob');
  const lire = async () => {
    const blobs = [];
    let cursor;
    do {
      const r = await list({ prefix: PREFIXE_BLOB, cursor, limit: 1000, abortSignal: AbortSignal.timeout(4000) });
      blobs.push(...r.blobs);
      cursor = r.hasMore ? r.cursor : null;
    } while (cursor);
    return blobs;
  };
  let minuterie;
  const delai = new Promise((ok, ko) => { minuterie = setTimeout(() => ko(new Error('liste du stockage : délai dépassé')), 5000); });
  try { return await Promise.race([lire(), delai]); } finally { clearTimeout(minuterie); }
}

let enCours = null; // un seul rafraîchissement à la fois par instance
async function rafraichir() {
  try {
    cache = { le: Date.now(), medias: lireListe(await listerStockage()) };
  } catch (e) {
    console.warn('[mediatheque] liste du stockage indisponible :', e.message);
    // Nouvel essai dans une minute ; en attendant, la dernière liste connue (ou aucune vidéo plutôt qu'un lecteur vide)
    cache = { le: Date.now() - DUREE_CACHE + 60 * 1000, medias: cache.medias || {} };
  }
  return cache.medias;
}

// Fichiers en ligne. Liste fraîche (10 min) : servie telle quelle. Liste périmée : servie tout de
// suite et rafraîchie en arrière-plan. Aucune liste : attendue (au plus 5 s), sauf si attendre = false.
async function medias({ attendre = true } = {}) {
  if (cache.medias && Date.now() - cache.le < DUREE_CACHE) return cache.medias;
  if (!enCours) enCours = rafraichir().finally(() => { enCours = null; });
  if (cache.medias) return cache.medias;
  return attendre ? enCours : {};
}
const viderCache = () => { cache = { le: 0, medias: null }; };

// Parue et pas encore retirée (une annonce datée disparaît une fois ses dates passées)
const parue = (v, maintenant) => (!v.publieLe || new Date(v.publieLe) <= maintenant) && (!v.retireLe || maintenant < new Date(v.retireLe));
// Adresse de la vignette, avec sa version (data/mediatheque.js : vignetteV) : une vignette remplacée
// change d'adresse, et ni le navigateur ni le service worker ne gardent l'ancienne image
const vignette = (code) => {
  const v = data.VIDEOS.find((x) => x.code === code);
  return `/images/mediatheque/${code}.webp?v=${(v && v.vignetteV) || 1}`;
};

// ─── Adresses de partage (demande de l'utilisateur, 1er janvier 2027) ───
// Rubrique : /mediatheque/<slug> (data/mediatheque.js). Vidéo : /mediatheque/video/<code>-<titre>, par
// exemple /mediatheque/video/tut-tp-06-l-electrolyse-de-l-eau. Le code seul désigne la vidéo : si son
// titre change, l'ancienne adresse mène (301) à la nouvelle, et les liens déjà partagés marchent encore.
const PAGE = '/mediatheque';
const slug = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const adresseVideo = (v) => `${PAGE}/video/${v.code.toLowerCase()}-${slug(v.titre)}`;
const adresseRubrique = (r) => `${PAGE}/${r.slug}`;
// Rubrique d'une adresse : son slug, ou une ancienne adresse (data/mediatheque.js : anciens)
const rubriqueDeSlug = (s) => {
  const x = String(s).toLowerCase();
  return data.RUBRIQUES.find((r) => r.slug === x) || data.RUBRIQUES.find((r) => (r.anciens || []).includes(x)) || null;
};
// « tut-tp-06-l-electrolyse-de-l-eau » → « TUT-TP-06 » (null si ce n'est pas une adresse de vidéo).
// Seul le début compte : une adresse retapée avec un accent ou coupée (« … ») mène encore à la vidéo.
function codeDeReference(ref) {
  const m = /^([a-z]+(?:-[a-z]+)?-\d{2})(?!\d)/.exec(String(ref || '').toLowerCase());
  return m ? m[1].toUpperCase() : null;
}
// Vidéo ouverte au public et parue d'après le catalogue seul (fichiers du stockage non regardés)
const attendue = (v, maintenant) => !!v && v.acces === 'P' && !v.masque && parue(v, maintenant);

// Vidéos visibles, dans l'ordre du catalogue, avec leurs fichiers (public seulement)
function visibles(maintenant, lesMedias) {
  return data.VIDEOS.filter((v) => !v.masque && parue(v, maintenant)).map((v) => {
    const commun = { vignette: vignette(v.code), adresse: adresseVideo(v) };
    if (v.acces !== 'P') return { ...v, h: '', v: '', ...commun }; // carte fermée, jamais de fichier
    const m = lesMedias[v.code] || {};
    return { ...v, h: m.H || '', v: m.V || '', ...commun };
  }).filter((v) => v.acces !== 'P' || v.h || v.v);
}

// Vidéos d'une rubrique à classer : [{ titre: 'Littéraire', niveaux: [{ niveau: '6e', videos }] }], dans l'ordre
// de data/mediatheque.js (FAMILLES, NIVEAUX), groupes vides retirés ; « Autres » pour ce qui n'y entre pas
function classer(videos) {
  const familles = data.FAMILLES.map((f) => ({
    titre: f.titre,
    niveaux: data.NIVEAUX.map((n) => ({ niveau: n, videos: videos.filter((v) => f.disciplines.includes(v.discipline) && v.niveau === n) }))
      .filter((g) => g.videos.length),
  })).filter((f) => f.niveaux.length);
  const classees = new Set(familles.flatMap((f) => f.niveaux.flatMap((g) => g.videos)));
  const autres = videos.filter((v) => !classees.has(v));
  if (autres.length) familles.push({ titre: 'Autres', niveaux: [{ niveau: '', videos: autres }] });
  return familles;
}

// Rubriques non vides, dans l'ordre, avec leurs vidéos (et leur classement si la rubrique le demande)
function rubriques(liste) {
  return data.RUBRIQUES.map((r) => {
    const videos = liste.filter((v) => v.code.startsWith(r.prefixe + '-'));
    return { ...r, adresse: adresseRubrique(r), videos, groupes: r.classer ? classer(videos) : null };
  }).filter((r) => r.videos.length);
}

// Ce que demande l'adresse : { video } ou { rubrique } à ouvrir, { rediriger, statut }, ou null (404).
// Seule une vidéo visible et ouverte au public a une page : pas encore parue, retirée, masquée,
// réservée ou inconnue, elle renvoie à la médiathèque (302), sans rien dire de la vidéo.
// Vidéo parue dont le fichier manque à la liste du stockage (panne du stockage, envoi en cours) :
// { indisponible: 'video' | 'rubrique' } — l'adresse partagée est gardée (« momentanément indisponible », 503).
function cible(liste, { ref, rub } = {}, maintenant = new Date()) {
  if (ref !== undefined) {
    const code = codeDeReference(ref);
    const v = code && liste.find((x) => x.code === code && x.acces === 'P');
    if (!v) {
      const fiche = code && data.VIDEOS.find((x) => x.code === code);
      return attendue(fiche, maintenant) ? { indisponible: 'video', video: null, rubrique: null } : { rediriger: PAGE, statut: 302 };
    }
    if (`${PAGE}/video/${ref}` !== v.adresse) return { rediriger: v.adresse, statut: 301 };
    return { video: v, rubrique: null };
  }
  if (rub !== undefined) {
    const r = rubriqueDeSlug(rub);
    if (!r) return null;
    const dansR = (v) => v.code.startsWith(r.prefixe + '-');
    // Rubrique affichée (cartes visibles, réservées comprises : son lien de partage doit marcher)
    if (!liste.some(dansR)) {
      return data.VIDEOS.some((v) => dansR(v) && attendue(v, maintenant))
        ? { indisponible: 'rubrique', video: null, rubrique: null } : { rediriger: PAGE, statut: 302 };
    }
    if (rub !== r.slug) return { rediriger: adresseRubrique(r), statut: 301 };
    return { video: null, rubrique: r };
  }
  return { video: null, rubrique: null };
}

// Ce que l'on sait de l'adresse par le catalogue seul, avant de lire la base et le stockage :
// null (404 : rubrique inconnue), { rediriger, statut } (vidéo inconnue, pas encore parue, retirée,
// masquée ou réservée), sinon undefined (à résoudre avec cible()).
function avantLecture({ ref, rub } = {}, maintenant = new Date()) {
  if (rub !== undefined && !rubriqueDeSlug(rub)) return null;
  if (ref !== undefined) {
    const code = codeDeReference(ref);
    if (!attendue(code && data.VIDEOS.find((x) => x.code === code), maintenant)) return { rediriger: PAGE, statut: 302 };
  }
  return undefined;
}

// Aperçu du lien (WhatsApp, Facebook…) : titre, description, vignette JPEG et adresse absolues.
// La version de la vignette est dans le chemin (…/TUT-TP-06.v3.jpg), pas en paramètre : chaque
// version a son adresse propre, gardée longtemps par le cache, et lue sans détour par les robots.
const vignetteJpeg = (code) => {
  const v = data.VIDEOS.find((x) => x.code === code);
  return `${PAGE}/vignette/${code}.v${(v && v.vignetteV) || 1}.jpg`;
};
// « 2:55 » → « 2 min 55 », « 0:45 » → « 45 s »
const enMinutes = (duree) => {
  const m = /^(\d+):(\d{2})$/.exec(String(duree || ''));
  if (!m) return duree;
  return m[1] === '0' ? `${Number(m[2])} s` : `${m[1]} min${m[2] === '00' ? '' : ' ' + m[2]}`;
};
function partage(base, { video, rubrique, liste, une } = {}) {
  if (video) {
    return {
      type: 'video.other', titre: `${video.titre} — Médiathèque EduWeb`, url: base + video.adresse,
      description: `${video.texte} Vidéo gratuite${video.duree ? ' (' + enMinutes(video.duree) + ')' : ''}, à regarder sur la médiathèque EduWeb.`,
      image: base + vignetteJpeg(video.code),
    };
  }
  if (rubrique) {
    // Vidéos ouvertes au public seulement : une carte réservée n'est ni annoncée ni montrée
    const ouvertes = (liste || []).filter((v) => v.code.startsWith(rubrique.prefixe + '-') && v.acces === 'P');
    const titres = ouvertes.slice(0, 3).map((v) => v.titre).join(' · ');
    return {
      type: 'website', titre: `${rubrique.titre} — Médiathèque EduWeb`, url: base + adresseRubrique(rubrique),
      description: rubrique.intro || (ouvertes.length
        ? `${ouvertes.length} vidéo${ouvertes.length > 1 ? 's' : ''} à regarder gratuitement : ${titres}${/[?!.…»]$/.test(titres) ? '' : '.'}`
        : 'Les vidéos de la médiathèque EduWeb.'),
      image: ouvertes.length ? base + vignetteJpeg(ouvertes[0].code) : '',
    };
  }
  return {
    type: 'website', titre: 'Médiathèque EduWeb : visites de leçon complète, capsules et TP', url: base + PAGE,
    description: 'Visites de leçon complète, capsules et TP virtuels commentés pas à pas, du primaire à la Terminale. Gratuit, sur téléphone ou ordinateur.',
    image: une ? base + vignetteJpeg(une.video.code) : '',
  };
}

// Vignette en JPEG pour les aperçus de liens (toutes les applications ne lisent pas le WebP).
// Fichier préparé à l'avance (scripts/mediatheque-vignettes-apercu.js) servi tel quel, seulement s'il
// vient de la vignette actuelle : même version et même empreinte de la WebP (apercu/manifeste.json).
// Sinon (vignette remplacée sans relancer le script), conversion de la vignette actuelle par sharp :
// jamais d'ancienne image sous une nouvelle adresse. Gardée en mémoire par instance et par version.
// null si la vidéo n'a pas de vignette.
const DOSSIER_VIGNETTES = path.join(__dirname, '..', 'public', 'images', 'mediatheque');
const versionVignette = (code) => {
  const v = data.VIDEOS.find((x) => x.code === code);
  return (v && v.vignetteV) || 1;
};
const empreinte = (octets) => crypto.createHash('sha256').update(octets).digest('hex');
let manifeste;
const lireManifeste = () => {
  if (manifeste === undefined) {
    try { manifeste = JSON.parse(fs.readFileSync(path.join(DOSSIER_VIGNETTES, 'apercu', 'manifeste.json'), 'utf8')); } catch (e) {
      console.warn('[mediatheque] manifeste des vignettes d’aperçu illisible (conversion à la volée) :', e.message);
      manifeste = {};
    }
  }
  return manifeste;
};
const jpegs = new Map();
async function vignetteEnJpeg(code) {
  if (!data.VIDEOS.some((v) => v.code === code)) return null;
  const cle = `${code}.v${versionVignette(code)}`;
  if (jpegs.has(cle)) return jpegs.get(cle);
  const source = path.join(DOSSIER_VIGNETTES, code + '.webp');
  if (!fs.existsSync(source)) return null;
  const webp = fs.readFileSync(source);
  const prevu = lireManifeste()[code];
  const prete = path.join(DOSSIER_VIGNETTES, 'apercu', code + '.jpg');
  let jpeg;
  if (prevu && prevu.v === versionVignette(code) && prevu.webp === empreinte(webp) && fs.existsSync(prete)) {
    jpeg = fs.readFileSync(prete);
  } else {
    const sharp = require('sharp'); // chargement paresseux, comme /api/sante/images
    jpeg = await sharp(webp).flatten({ background: '#ffffff' }).jpeg({ quality: 86, mozjpeg: true }).toBuffer();
  }
  jpegs.set(cle, jpeg);
  return jpeg;
}

// Aperçu du lien sans attendre la base ni le stockage : pour les robots d'aperçu (WhatsApp,
// Facebook…), qui abandonnent la vignette si la page tarde, et pour une vidéo parue mais
// momentanément sans fichier. Mêmes règles que la page (cible), avec la liste du stockage déjà en
// mémoire (lesMedias) si l'instance en a une, sinon d'après le catalogue seul (fichiers supposés
// présents). Vidéo ou rubrique parue mais sans fichier : l'aperçu la garde (le lien partagé aussi).
// null (404), { rediriger, statut }, ou { video, rubrique, partage }.
const TOUS_PRESENTS = new Proxy({}, { get: () => ({ H: '1' }) });
function apercuCatalogue(base, demande = {}, maintenant = new Date(), lesMedias = null) {
  const avant = avantLecture(demande, maintenant);
  if (avant !== undefined) return avant;
  const essai = (m) => { const liste = visibles(maintenant, m); return { liste, c: cible(liste, demande, maintenant) }; };
  let { liste, c } = essai(lesMedias && Object.keys(lesMedias).length ? lesMedias : TOUS_PRESENTS);
  if (c && c.indisponible) ({ liste, c } = essai(TOUS_PRESENTS));
  if (!c || c.rediriger) return c;
  const { video, rubrique } = c;
  return { video, rubrique, partage: partage(base, { video, rubrique, liste, une: aLaUne(liste) }) };
}

function aLaUne(liste) {
  const code = data.A_LA_UNE.find((c) => liste.some((v) => v.code === c && v.acces === 'P'));
  const v = code ? liste.find((x) => x.code === code) : liste.find((x) => x.acces === 'P');
  if (!v) return null;
  return { video: v, image: v.code === 'PUB-LEC-04' ? '/images/mediatheque/une.webp?v=1' : v.vignette };
}

const disciplines = (liste) => [...new Set(liste.map((v) => v.discipline))]
  .filter((d) => d !== 'EduWeb').sort((a, b) => a.localeCompare(b, 'fr'));

const fcfa = (n) => n.toLocaleString('fr-FR').replace(/\s/g, '\u00a0') + '\u00a0FCFA';

// ─── Compteur de visionnage (demande de l'utilisateur, 1er janvier 2027) ───
// Une ligne de SiteStat par vidéo, d'identifiant « video:<CODE> », dont « visits » compte les
// visionnages : aucune table nouvelle, donc aucune migration (les autres lignes de SiteStat sont
// lues une à une par leur identifiant, jamais en liste). Une vue est comptée quand la lecture a
// réellement commencé (3 secondes de lecture) ; un même navigateur ne recompte pas la même vidéo avant
// 6 heures. Côté serveur (mémoire de chaque instance) : un même navigateur (identifiant aléatoire gardé par
// la page, jamais enregistré en base) pas avant 2 minutes ; une même adresse internet, partagée par une
// classe, un cybercafé ou les abonnés d'un opérateur mobile, au plus 30 vues d'une vidéo par 10 minutes.
const CLE_VUES = 'video:';
const DELAI_CONNEXION = 2 * 60 * 1000;
const FENETRE_ADRESSE = 10 * 60 * 1000, MAX_PAR_ADRESSE = 30;
const dernieresVues = new Map(); // « ip|navigateur|code » → instant de la dernière vue comptée
const vuesParAdresse = new Map(); // « ip|code » → instants des vues comptées dans la fenêtre
let derniersCompteurs = null; // derniers compteurs lus : repli si la base ne répond pas

async function vues(prisma) {
  try {
    const lignes = await prisma.siteStat.findMany({ where: { id: { startsWith: CLE_VUES } }, select: { id: true, visits: true } });
    derniersCompteurs = Object.fromEntries(lignes.map((l) => [l.id.slice(CLE_VUES.length), l.visits]));
    return derniersCompteurs;
  } catch (e) {
    console.warn('[mediatheque] compteurs indisponibles :', e.message);
    return derniersCompteurs || {}; // plutôt les derniers nombres connus que « 0 vue » partout
  }
}

// Compte une vue si la vidéo est ouverte au public, parue et non masquée, d'après le catalogue seul ; renvoie
// true si elle est comptée. Le stockage n'est plus consulté : une instance qui vient de démarrer (liste vide)
// ou dont la liste date d'avant l'envoi d'un fichier refusait des vues réelles (constaté le 2 janvier 2027).
// navigateur : identifiant aléatoire envoyé par la page (absent : l'adresse seule sert de filtre, 2 min).
async function compterVue(prisma, { code, ip, navigateur, maintenant = new Date() }) {
  const fiche = data.VIDEOS.find((x) => x.code === code);
  if (!attendue(fiche, maintenant)) return false;
  const t = maintenant.getTime();
  const nav = /^[a-z0-9]{8,32}$/i.test(String(navigateur || '')) ? String(navigateur) : '';
  const cle = (ip || '?') + '|' + nav + '|' + code, cleAdresse = (ip || '?') + '|' + code;
  if (t - (dernieresVues.get(cle) || 0) < DELAI_CONNEXION) return false;
  const recentes = (vuesParAdresse.get(cleAdresse) || []).filter((x) => t - x < FENETRE_ADRESSE);
  if (recentes.length >= MAX_PAR_ADRESSE) return false;
  if (dernieresVues.size > 50000) dernieresVues.clear(); // garde-fous mémoire
  if (vuesParAdresse.size > 50000) vuesParAdresse.clear();
  const avant = dernieresVues.get(cle);
  dernieresVues.set(cle, t);
  vuesParAdresse.set(cleAdresse, recentes.concat(t));
  try {
    await prisma.siteStat.upsert({
      where: { id: CLE_VUES + code },
      create: { id: CLE_VUES + code, visits: 1 },
      update: { visits: { increment: 1 } },
    });
  } catch (e) {
    // Rien d'écrit : la vue pourra être renvoyée tout de suite
    if (avant === undefined) dernieresVues.delete(cle); else dernieresVues.set(cle, avant);
    vuesParAdresse.set(cleAdresse, recentes);
    throw e;
  }
  return true;
}

// Aperçu de la médiathèque pour la page d'accueil (demande de l'utilisateur, 1er janvier 2027) :
// vidéos publiques parues, d'après le catalogue seul (l'accueil n'attend jamais le stockage).
const APERCU_ACCUEIL = ['PUB-LEC-04', 'TUT-TP-02', 'CAP-04', 'CAP-09', 'TUT-TP-01', 'CAP-05'];
// compteurs : { CODE: vues } (vues()) — chaque vignette montre son compteur de visionnage
function apercuAccueil(maintenant = new Date(), nombre = 3, compteurs = {}) {
  const liste = data.VIDEOS.filter((v) => v.acces === 'P' && !v.masque && parue(v, maintenant));
  const choisies = APERCU_ACCUEIL.map((c) => liste.find((v) => v.code === c)).filter(Boolean);
  for (const v of liste) if (choisies.length < nombre && !choisies.includes(v)) choisies.push(v);
  return {
    total: liste.length,
    videos: choisies.slice(0, nombre).map((v) => ({
      code: v.code, titre: v.titre, vignette: vignette(v.code), duree: v.duree, adresse: adresseVideo(v),
      vues: compteurs[v.code] || 0, libelleVues: libelleVues(compteurs[v.code] || 0),
    })),
  };
}

const libelleVues = (n) => `${(n || 0).toLocaleString('fr-FR').replace(/\s/g, '\u00a0')}\u00a0vue${(n || 0) > 1 ? 's' : ''}`;

module.exports = {
  visibles, rubriques, aLaUne, disciplines, fcfa, medias, lireListe, viderCache, PREFIXE_BLOB,
  vues, compterVue, libelleVues, CLE_VUES, apercuAccueil,
  slug, adresseVideo, adresseRubrique, codeDeReference, cible, avantLecture, partage, vignetteEnJpeg, vignette,
  vignetteJpeg, versionVignette, apercuCatalogue,
};
