// Vignettes JPEG des aperçus de liens partagés (WhatsApp, Facebook…), préparées à l'avance depuis
// les vignettes WebP de la médiathèque : le serveur les sert telles quelles, sans conversion à la
// volée (lente au réveil d'une instance, et l'aperçu abandonne si l'image tarde).
// apercu/manifeste.json garde, pour chaque vidéo, la version (vignetteV) et l'empreinte de la WebP
// d'origine : le serveur ne sert un JPEG préparé que s'il vient de la vignette actuelle.
// À relancer après tout ajout ou remplacement de vignette (tests/mediatheque.test.js le vérifie) :
//   node scripts/mediatheque-vignettes-apercu.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const data = require('../data/mediatheque');

const SOURCE = path.join(__dirname, '..', 'public', 'images', 'mediatheque');
const CIBLE = path.join(SOURCE, 'apercu');
const MANIFESTE = path.join(CIBLE, 'manifeste.json');

(async () => {
  fs.mkdirSync(CIBLE, { recursive: true });
  // Manifeste absent : premier passage, seulement s'il n'y a encore aucune vignette préparée. Absent
  // ou illisible (conflit de fusion…) sinon : arrêt, le garde-fou ci-dessous ne pourrait rien vérifier.
  let ancien = {};
  if (fs.existsSync(MANIFESTE)) {
    try { ancien = JSON.parse(fs.readFileSync(MANIFESTE, 'utf8')); } catch (e) {
      console.error(`manifeste.json illisible (${e.message}) : le reprendre dans git (git checkout -- ${path.relative(process.cwd(), MANIFESTE)}), puis relancer`);
      process.exit(1);
    }
  } else if (fs.readdirSync(CIBLE).some((f) => f.endsWith('.jpg'))) {
    console.error('manifeste.json absent alors que des vignettes sont préparées : le reprendre dans git, puis relancer');
    process.exit(1);
  }
  const manifeste = {};
  const erreurs = [];
  for (const v of data.VIDEOS) {
    const fichier = path.join(SOURCE, v.code + '.webp');
    if (!fs.existsSync(fichier)) continue;
    const webp = fs.readFileSync(fichier);
    const entree = { v: v.vignetteV || 1, webp: crypto.createHash('sha256').update(webp).digest('hex') };
    // Vignette remplacée sous la même version : son adresse, gardée un an par les caches, montrerait l'ancienne
    if (ancien[v.code] && ancien[v.code].v === entree.v && ancien[v.code].webp !== entree.webp) {
      erreurs.push(`${v.code} : vignette remplacée, augmenter vignetteV (${entree.v} → ${entree.v + 1}) dans data/mediatheque.js`);
      continue;
    }
    const jpeg = await sharp(webp).flatten({ background: '#ffffff' }).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
    fs.writeFileSync(path.join(CIBLE, v.code + '.jpg'), jpeg);
    manifeste[v.code] = entree;
  }
  // Vidéos retirées du catalogue : leur aperçu part aussi
  for (const f of fs.readdirSync(CIBLE)) {
    const code = f.replace(/\.jpg$/, '');
    if (f.endsWith('.jpg') && !manifeste[code] && !erreurs.some((e) => e.startsWith(code + ' '))) fs.unlinkSync(path.join(CIBLE, f));
  }
  if (erreurs.length) {
    console.error(erreurs.join('\n'));
    process.exit(1);
  }
  fs.writeFileSync(MANIFESTE, JSON.stringify(manifeste, null, 1) + '\n');
  console.log(`${Object.keys(manifeste).length} vignette(s) d'aperçu dans public/images/mediatheque/apercu`);
})();
