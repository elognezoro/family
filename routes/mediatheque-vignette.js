// Vignette d'une vidéo de la médiathèque en JPEG, pour l'aperçu des liens partagés (WhatsApp,
// Facebook… ne lisent pas tous le WebP) : /mediatheque/vignette/<CODE>.v<version>.jpg (les premières
// adresses, /mediatheque/vignette/<CODE>.jpg?v=<version>, marchent encore).
// Monté AVANT la session (server.js), comme les photos de profil : réponse sans cookie ni visite
// comptée, donc gardée par le cache de Vercel.
const express = require('express');
const router = express.Router();
const mt = require('../services/mediatheque');

router.get('/:fichier', async (req, res, next) => {
  const m = /^([A-Z]+(?:-[A-Z]+)?-\d{2})(\.v\d+)?\.jpg$/.exec(req.params.fichier);
  if (!m) return next();
  try {
    const jpeg = await mt.vignetteEnJpeg(m[1]);
    if (!jpeg) return next();
    // Adresse versionnée : l'image de cette adresse ne change jamais (nouvelle vignette = nouvelle version)
    res.set('Cache-Control', m[2] ? 'public, max-age=2592000, s-maxage=31536000, immutable' : 'public, max-age=86400, s-maxage=604800');
    res.type('jpg').send(jpeg);
  } catch (e) {
    console.warn('[mediatheque] vignette JPEG :', e.message);
    res.redirect(302, mt.vignette(m[1])); // à défaut, la vignette WebP
  }
});

// Adresse mal encodée (« % » isolé) : page introuvable, pas « erreur serveur »
router.use((err, req, res, next) => next(err instanceof URIError ? undefined : err));

module.exports = router;
