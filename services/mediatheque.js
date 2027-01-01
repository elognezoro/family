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

const parue = (v, maintenant) => !v.publieLe || new Date(v.publieLe) <= maintenant;
const vignette = (code) => `/images/mediatheque/${code}.webp`;

// Vidéos visibles, dans l'ordre du catalogue, avec leurs fichiers (public seulement)
function visibles(maintenant, lesMedias) {
  return data.VIDEOS.filter((v) => parue(v, maintenant)).map((v) => {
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

module.exports = { visibles, rubriques, aLaUne, disciplines, fcfa, medias, lireListe, viderCache, PREFIXE_BLOB };
