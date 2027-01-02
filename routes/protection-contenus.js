// Protection des contenus EduWeb (demande de l'utilisateur, 2 janvier 2027 : « Tous ces contenus, propriétés
// intellectuelles, doivent être protégés contre toute reproduction, tout plagiat »).
// Droits réservés sur toute fouille de textes et de données (protocole TDMRep du W3C) : en-tête sur chaque réponse
// et fichier /.well-known/tdmrep.json (express.static ignore les dossiers qui commencent par un point).
// Le reste : public/robots.txt, la mention du pied de page (footer.rights) et les balises de views/layouts/main.ejs.
// Aucun blocage technique n'est absolu : ces signaux affirment les droits, ils n'empêchent pas une copie.
const express = require('express');

const router = express.Router();

router.use((req, res, next) => {
  res.set('tdm-reservation', '1');
  next();
});

router.get('/.well-known/tdmrep.json', (req, res) => {
  res.set('Cache-Control', 'public, max-age=86400').json([{ location: '/*', 'tdm-reservation': 1 }]);
});

module.exports = router;
