// Médiathèque EduWeb : ce qui est visible à un instant donné (voir data/mediatheque.js).
// Rien n'est envoyé au navigateur pour une vidéo pas encore parue, sans fichier, ou réservée :
// ni carte, ni adresse de fichier.
//
// Les fichiers vidéo sont dans Vercel Blob, sous eduweb/mediatheque/<CODE>_<H|V>-<suffixe aléatoire>.mp4
// (scripts/mediatheque-envoyer.js). Leurs adresses ne sont écrites nulle part dans le dépôt (public) :
// le serveur les retrouve par la liste du stockage, qui exige le jeton, et ne les donne qu'une fois
// la vidéo parue. Une vidéo programmée (parcours de leçon) reste ainsi introuvable avant sa date.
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

async function medias(maintenant = Date.now()) {
  if (cache.medias && maintenant - cache.le < DUREE_CACHE) return cache.medias;
  try {
    const { list } = require('@vercel/blob');
    const blobs = [];
    let cursor;
    do {
      const r = await list({ prefix: PREFIXE_BLOB, cursor, limit: 1000 });
      blobs.push(...r.blobs);
      cursor = r.hasMore ? r.cursor : null;
    } while (cursor);
    cache = { le: maintenant, medias: lireListe(blobs) };
  } catch (e) {
    console.warn('[mediatheque] liste du stockage indisponible :', e.message);
    if (!cache.medias) return {}; // rien de connu : aucune vidéo plutôt qu'un lecteur vide
    cache.le = maintenant - DUREE_CACHE + 60 * 1000; // nouvel essai dans une minute, avec la dernière liste connue
  }
  return cache.medias;
}
const viderCache = () => { cache = { le: 0, medias: null }; };

// Parue et pas encore retirée (une annonce datée disparaît une fois ses dates passées)
const parue = (v, maintenant) => (!v.publieLe || new Date(v.publieLe) <= maintenant) && (!v.retireLe || maintenant < new Date(v.retireLe));
const vignette = (code) => `/images/mediatheque/${code}.webp`;

// Vidéos visibles, dans l'ordre du catalogue, avec leurs fichiers (public seulement)
function visibles(maintenant, lesMedias) {
  return data.VIDEOS.filter((v) => !v.masque && parue(v, maintenant)).map((v) => {
    if (v.acces !== 'P') return { ...v, h: '', v: '', vignette: vignette(v.code) }; // carte fermée, jamais de fichier
    const m = lesMedias[v.code] || {};
    return { ...v, h: m.H || '', v: m.V || '', vignette: vignette(v.code) };
  }).filter((v) => v.acces !== 'P' || v.h || v.v);
}

// Rubriques non vides, dans l'ordre, avec leurs vidéos
function rubriques(liste) {
  return data.RUBRIQUES.map((r) => ({ ...r, videos: liste.filter((v) => v.code.startsWith(r.prefixe + '-')) }))
    .filter((r) => r.videos.length);
}

function aLaUne(liste) {
  const code = data.A_LA_UNE.find((c) => liste.some((v) => v.code === c && v.acces === 'P'));
  const v = code ? liste.find((x) => x.code === code) : liste.find((x) => x.acces === 'P');
  if (!v) return null;
  return { video: v, image: v.code === 'PUB-LEC-04' ? '/images/mediatheque/une.webp' : v.vignette };
}

const disciplines = (liste) => [...new Set(liste.map((v) => v.discipline))]
  .filter((d) => d !== 'EduWeb').sort((a, b) => a.localeCompare(b, 'fr'));

const fcfa = (n) => n.toLocaleString('fr-FR').replace(/\s/g, '\u00a0') + '\u00a0FCFA';

// ─── Compteur de visionnage (demande de l'utilisateur, 1er janvier 2027) ───
// Une ligne de SiteStat par vidéo, d'identifiant « video:<CODE> », dont « visits » compte les
// visionnages : aucune table nouvelle, donc aucune migration (les autres lignes de SiteStat sont
// lues une à une par leur identifiant, jamais en liste). Une vue est comptée quand la lecture a
// réellement commencé (3 secondes) ; un même navigateur ne recompte pas la même vidéo avant 6 heures,
// et une même connexion pas avant 10 minutes.
const CLE_VUES = 'video:';
const DELAI_CONNEXION = 10 * 60 * 1000;
const dernieresVues = new Map(); // « ip|code » → instant de la dernière vue comptée (par instance)

async function vues(prisma) {
  try {
    const lignes = await prisma.siteStat.findMany({ where: { id: { startsWith: CLE_VUES } }, select: { id: true, visits: true } });
    return Object.fromEntries(lignes.map((l) => [l.id.slice(CLE_VUES.length), l.visits]));
  } catch (e) {
    console.warn('[mediatheque] compteurs indisponibles :', e.message);
    return {};
  }
}

// Compte une vue si la vidéo est visible et ouverte au public ; renvoie true si elle est comptée
async function compterVue(prisma, { code, ip, maintenant = new Date(), lesMedias }) {
  const v = visibles(maintenant, lesMedias).find((x) => x.code === code && x.acces === 'P');
  if (!v) return false;
  const cle = (ip || '?') + '|' + code, t = maintenant.getTime();
  if (t - (dernieresVues.get(cle) || 0) < DELAI_CONNEXION) return false;
  dernieresVues.set(cle, t);
  if (dernieresVues.size > 50000) dernieresVues.clear(); // garde-fou mémoire
  await prisma.siteStat.upsert({
    where: { id: CLE_VUES + code },
    create: { id: CLE_VUES + code, visits: 1 },
    update: { visits: { increment: 1 } },
  });
  return true;
}

const libelleVues = (n) => `${(n || 0).toLocaleString('fr-FR').replace(/\s/g, '\u00a0')}\u00a0vue${(n || 0) > 1 ? 's' : ''}`;

module.exports = {
  visibles, rubriques, aLaUne, disciplines, fcfa, medias, lireListe, viderCache, PREFIXE_BLOB,
  vues, compterVue, libelleVues, CLE_VUES,
};
