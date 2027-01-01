// Médiathèque EduWeb (/mediatheque) : vidéos ouvertes à tous, qui conduisent vers l'abonnement
// annuel aux cours d'E-School EduWeb (création de compte, puis choix d'un ou plusieurs cours).
const express = require('express');
const router = express.Router();
const data = require('../data/mediatheque');
const mt = require('../services/mediatheque');

router.get('/', async (req, res) => {
  const liste = mt.visibles(new Date(), await mt.medias());
  // Données du lecteur et des filtres : seulement les vidéos visibles (jamais de fichier réservé)
  const lecteur = liste.map((v) => ({
    c: v.code, t: v.titre, p: v.texte, y: v.cycle, d: v.discipline, co: v.cours, px: v.prix,
    a: v.acces, h: v.h, v: v.v, m: v.duree, cta: v.cta || '',
  }));
  res.render('mediatheque', {
    title: 'Médiathèque — leçons filmées, capsules et TP · EduWeb',
    bodyClass: 'page-mediatheque',
    rubriques: mt.rubriques(liste),
    une: mt.aLaUne(liste),
    disciplines: mt.disciplines(liste),
    nombre: liste.length,
    lecteur: JSON.stringify(lecteur).replace(/</g, '\\u003c'),
    tarifs: data.TARIFS,
    eschool: data.ESCHOOL,
    fcfa: mt.fcfa,
  });
});

module.exports = router;
