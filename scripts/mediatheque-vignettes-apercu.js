// Vignettes JPEG des aperçus de liens partagés (WhatsApp, Facebook…), préparées à l'avance depuis
// les vignettes WebP de la médiathèque : le serveur les sert telles quelles, sans conversion à la
// volée (lente au redémarrage d'une instance, et l'aperçu abandonne si l'image tarde).
// À relancer après tout ajout ou remplacement de vignette (tests/mediatheque.test.js le vérifie) :
//   node scripts/mediatheque-vignettes-apercu.js
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const data = require('../data/mediatheque');

const SOURCE = path.join(__dirname, '..', 'public', 'images', 'mediatheque');
const CIBLE = path.join(SOURCE, 'apercu');

(async () => {
  fs.mkdirSync(CIBLE, { recursive: true });
  let n = 0;
  for (const v of data.VIDEOS) {
    const webp = path.join(SOURCE, v.code + '.webp');
    if (!fs.existsSync(webp)) continue;
    const jpeg = await sharp(webp).flatten({ background: '#ffffff' }).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
    fs.writeFileSync(path.join(CIBLE, v.code + '.jpg'), jpeg);
    n++;
  }
  console.log(`${n} vignette(s) d'aperçu dans public/images/mediatheque/apercu`);
})();
