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

// strict : l'erreur remonte (page d'administration : dire que les compteurs manquent plutôt qu'afficher 0)
async function vues(prisma, { strict = false } = {}) {
  try {
    const lignes = await prisma.siteStat.findMany({ where: { id: { startsWith: CLE_VUES } }, select: { id: true, visits: true } });
    derniersCompteurs = Object.fromEntries(lignes.map((l) => [l.id.slice(CLE_VUES.length), l.visits]));
    return derniersCompteurs;
  } catch (e) {
    if (strict) throw e;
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

// ─── Statistiques des vues (demande de l'utilisateur, 2 janvier 2027) ───
// Table VueVideo : une ligne par vue comptée ; ni adresse IP ni nom (choix de l'utilisateur : genre tiré
// du seul profil des comptes connectés, statistiques réservées aux administrateurs).
const enSecondes = (duree) => { const m = /^(\d+):([0-5]\d)$/.exec(String(duree || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : 0; };
// indice : « tablette » envoyé par la page pour un iPad, qui se présente comme un Mac (écran tactile)
function appareilDe(ua, indice) {
  const u = String(ua || '');
  if (indice === 'tablette' && /Macintosh|X11; Linux/.test(u)) return 'tablette';
  if (/iPad|Tablet|PlayBook|Silk|Kindle/i.test(u) || (/Android/i.test(u) && !/Mobile/i.test(u))) return 'tablette';
  if (/Mobi|iPhone|iPod|Android|Windows Phone|Opera Mini|IEMobile/i.test(u)) return 'telephone';
  return 'ordinateur';
}
const paysDe = (p) => (/^[A-Za-z]{2}$/.test(String(p || '')) && !/^XX$/i.test(p) ? String(p).toUpperCase() : null);

// Enregistre le détail d'une vue déjà comptée ; renvoie son identifiant (pour la durée regardée), ou null
// Identifiant de la vue choisi par la page (24 caractères aléatoires) : la page peut envoyer le temps regardé
// tout de suite, même rechargée ou rouverte avant la réponse
const ID_VUE = /^v[a-z0-9]{24}$/;
async function enregistrerVue(prisma, { id, code, format, source, pays, ua, indice, utilisateur, maintenant = new Date() }) {
  const fiche = data.VIDEOS.find((x) => x.code === code);
  if (!fiche) return null;
  let genre = null, role = null;
  if (utilisateur && utilisateur.id) {
    try {
      const u = await prisma.user.findUnique({ where: { id: utilisateur.id }, select: { gender: true, role: true } });
      if (u) { genre = ['Femme', 'Homme'].includes(u.gender) ? u.gender : null; role = u.role || null; }
    } catch (e) { /* non bloquant : vue enregistrée sans genre */ }
  }
  try {
    const l = await prisma.vueVideo.create({
      data: {
        ...(ID_VUE.test(String(id || '')) ? { id: String(id) } : {}),
        code, creeLe: maintenant, duree: enSecondes(fiche.duree), pays: paysDe(pays), appareil: appareilDe(ua, indice),
        format: ['H', 'V'].includes(format) ? format : null, source: ['lien', 'site'].includes(source) ? source : null, genre, role,
      },
      select: { id: true },
    });
    return l.id;
  } catch (e) {
    console.warn('[mediatheque] vue détaillée non enregistrée :', e.message); // table absente : la vue reste comptée
    return null;
  }
}

// Temps regardé d'une vue (envoyé par la page pendant et après la lecture, y compris quand la même vidéo est
// rouverte dans les 6 h) : secondes jouées (passages revus compris), bornées à trois fois la durée de la vidéo
// et à 4 h ; couvert : secondes distinctes de la vidéo vues, bornées à sa durée. Les deux ne font que croître ;
// accepté pendant 24 h.
const DUREE_MAX_VUE = 4 * 3600;
async function noterDuree(prisma, { id, secondes, couvert, maintenant = new Date() }) {
  const s = Math.floor(Number(secondes)), c = Math.max(0, Math.floor(Number(couvert) || 0));
  if (!/^[a-z0-9]{10,40}$/i.test(String(id || '')) || !(s > 0)) return false;
  try {
    for (let essai = 0; essai < 3; essai++) {
      const l = await prisma.vueVideo.findUnique({ where: { id }, select: { duree: true, creeLe: true, secondes: true, couvert: true } });
      if (!l || maintenant.getTime() - new Date(l.creeLe).getTime() > 24 * 3600 * 1000) return false;
      const sec = Math.max(l.secondes || 0, Math.min(s, DUREE_MAX_VUE, Math.max(60, (l.duree || 0) * 3)));
      const cou = Math.max(l.couvert || 0, Math.min(c, l.duree > 0 ? l.duree : 60, sec));
      if (sec === (l.secondes || 0) && cou === (l.couvert || 0)) return false;
      // Mise à jour seulement si la ligne n'a pas changé entre-temps (deux envois simultanés) ; sinon on relit
      const r = await prisma.vueVideo.updateMany({ where: { id, secondes: l.secondes || 0, couvert: l.couvert || 0 }, data: { secondes: sec, couvert: cou } });
      if (r.count > 0) return true;
    }
    return false;
  } catch (e) {
    console.warn('[mediatheque] durée non notée :', e.message);
    return false;
  }
}

// Tableaux de la page d'administration, d'après les vues détaillées de la période et les compteurs
const LIBELLES_STATS = {
  appareil: { telephone: 'Téléphone', tablette: 'Tablette', ordinateur: 'Ordinateur' },
  format: { H: 'Horizontale', V: 'Verticale' },
  source: { lien: 'Lien partagé (arrivée de l’extérieur)', site: 'Depuis le site' },
  role: { parent: 'Parent', coach: 'Coach', commercial: 'Commercial', candidat: 'Candidat (tests psychotechniques)', admin: 'Administrateur' },
};
const drapeau = (c) => (/^[A-Z]{2}$/.test(c || '') ? String.fromCodePoint(...[...c].map((x) => 0x1f1a5 + x.charCodeAt(0))) : '');
function nomPays(c) {
  if (!c) return 'Inconnu';
  try { const n = require('../data/countries').countryName(c.toLowerCase()); if (n && n.toUpperCase() !== c) return n; } catch (e) { /* liste absente */ }
  try { return new Intl.DisplayNames(['fr'], { type: 'region' }).of(c) || c; } catch (e) { return c; }
}
// Part de la vidéo vue : secondes distinctes (revoir un passage ne la fait pas monter)
const tauxDe = (l) => (l.duree > 0 ? Math.min(1, (l.couvert || 0) / l.duree) : null);
function resume(lignes) {
  const taux = lignes.map(tauxDe).filter((t) => t !== null);
  const secondes = lignes.reduce((a, l) => a + (l.secondes || 0), 0);
  return {
    vues: lignes.length, secondes,
    moyenne: lignes.length ? secondes / lignes.length : 0,
    taux: taux.length ? taux.reduce((a, t) => a + t, 0) / taux.length : null,
    completes: taux.filter((t) => t >= 0.9).length,
  };
}
function repartition(lignes, cle, libelle) {
  const groupes = new Map();
  for (const l of lignes) { const k = cle(l) || ''; if (!groupes.has(k)) groupes.set(k, []); groupes.get(k).push(l); }
  return [...groupes.entries()].map(([k, ls]) => ({ cle: k, libelle: libelle(k), ...resume(ls), part: ls.length / (lignes.length || 1) }))
    .sort((a, b) => b.vues - a.vues || (a.cle === '') - (b.cle === '') || String(a.libelle).localeCompare(String(b.libelle), 'fr')); // à égalité, « inconnu » en dernier
}
const jourUTC = (t) => new Date(t).toISOString().slice(0, 10);
const minuitUTC = (t) => { const x = new Date(t); x.setUTCHours(0, 0, 0, 0); return x; };
// Début d'une période de N jours : minuit (UTC = heure d'Abidjan) du premier des N jours du calendrier, aujourd'hui
// compris ; ainsi les totaux et le graphique « Vues par jour » portent exactement sur les mêmes vues
const debutPeriode = (maintenant, jours) => new Date(minuitUTC(maintenant).getTime() - (jours - 1) * 864e5);
function statistiques(lignes, { compteurs = {}, maintenant = new Date(), jours = null } = {}) {
  const rubriqueDe = (code) => data.RUBRIQUES.find((r) => code.startsWith(r.prefixe + '-'));
  const codes = new Set([
    ...data.VIDEOS.filter((v) => !v.masque && parue(v, maintenant)).map((v) => v.code),
    ...Object.keys(compteurs), ...lignes.map((l) => l.code),
  ]);
  const parCode = new Map();
  lignes.forEach((l) => { if (!parCode.has(l.code)) parCode.set(l.code, []); parCode.get(l.code).push(l); });
  const parVideo = [...codes].map((code) => {
    const v = data.VIDEOS.find((x) => x.code === code) || {};
    const r = rubriqueDe(code);
    return { code, titre: v.titre || code, rubrique: r ? r.titre : '', discipline: v.discipline || '', cours: v.cours || '', compteur: compteurs[code] || 0, ...resume(parCode.get(code) || []) };
  }).sort((a, b) => b.vues - a.vues || b.compteur - a.compteur || a.code.localeCompare(b.code));
  // Vues par jour (UTC = heure d'Abidjan), jours du calendrier : la période choisie, ou depuis le jour de la
  // première vue détaillée (les 366 derniers jours au plus). Boucle plutôt que Math.min(...) : des centaines de
  // milliers de lignes dépasseraient la pile.
  let premiere = null;
  for (const l of lignes) { const t = new Date(l.creeLe).getTime(); if (premiere === null || t < premiere) premiere = t; }
  const aujourdhui = minuitUTC(maintenant).getTime();
  const nbJours = jours || (premiere !== null ? Math.min(366, Math.round((aujourdhui - minuitUTC(premiere).getTime()) / 864e5) + 1) : 0);
  const parJour = [];
  for (let i = nbJours - 1; i >= 0; i--) parJour.push({ jour: jourUTC(aujourdhui - i * 864e5), vues: 0, secondes: 0 });
  const indexJour = new Map(parJour.map((j, i) => [j.jour, i]));
  lignes.forEach((l) => { const i = indexJour.get(jourUTC(l.creeLe)); if (i !== undefined) { parJour[i].vues++; parJour[i].secondes += l.secondes || 0; } });
  const L = LIBELLES_STATS;
  return {
    total: { compteur: Object.values(compteurs).reduce((a, n) => a + n, 0), videos: parCode.size, premiere: premiere ? new Date(premiere) : null, ...resume(lignes) },
    parVideo,
    parPays: repartition(lignes, (l) => l.pays, (k) => (k ? drapeau(k) + ' ' + nomPays(k) : 'Inconnu')),
    parAppareil: repartition(lignes, (l) => l.appareil, (k) => L.appareil[k] || 'Inconnu'),
    parGenre: repartition(lignes, (l) => l.genre, (k) => k || 'Non renseigné (visiteur non connecté ou profil sans genre)'),
    parRole: repartition(lignes, (l) => l.role, (k) => (k ? L.role[k] || k : 'Visiteur non connecté')),
    parSource: repartition(lignes, (l) => l.source, (k) => L.source[k] || 'Inconnue'),
    parFormat: repartition(lignes, (l) => l.format, (k) => L.format[k] || 'Inconnu'),
    parRubrique: repartition(lignes, (l) => (rubriqueDe(l.code) || {}).titre, (k) => k || 'Autre'),
    parDiscipline: repartition(lignes, (l) => (data.VIDEOS.find((x) => x.code === l.code) || {}).discipline, (k) => k || 'Autre'),
    parJour,
  };
}
// « 2 h 05 min », « 4 min 07 s », « 45 s »
function dureeLisible(s) {
  s = Math.round(s || 0);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  if (h) return h + '\u00a0h\u00a0' + String(m).padStart(2, '0') + '\u00a0min';
  if (m) return m + '\u00a0min\u00a0' + String(r).padStart(2, '0') + '\u00a0s';
  return r + '\u00a0s';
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
  debutPeriode,
  visibles, rubriques, aLaUne, disciplines, fcfa, medias, lireListe, viderCache, PREFIXE_BLOB,
  vues, compterVue, libelleVues, CLE_VUES, apercuAccueil,
  enregistrerVue, noterDuree, statistiques, dureeLisible, appareilDe, enSecondes,
  slug, adresseVideo, adresseRubrique, codeDeReference, cible, avantLecture, partage, vignetteEnJpeg, vignette,
  vignetteJpeg, versionVignette, apercuCatalogue,
};
