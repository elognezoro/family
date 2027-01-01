// Médiathèque EduWeb (/mediatheque) : vidéos ouvertes à tous, qui conduisent vers l'abonnement
// annuel aux cours d'E-School EduWeb (création de compte, puis choix d'un ou plusieurs cours).
const express = require('express');
const router = express.Router();
const prisma = require('../data/prisma-store');
const data = require('../data/mediatheque');
const mt = require('../services/mediatheque');

router.get('/', async (req, res) => {
  const [lesMedias, compteurs] = await Promise.all([mt.medias(), mt.vues(prisma)]);
  const liste = mt.visibles(new Date(), lesMedias).map((v) => ({ ...v, vues: compteurs[v.code] || 0 }));
  // Données du lecteur et des filtres : seulement les vidéos visibles (jamais de fichier réservé)
  const lecteur = liste.map((v) => ({
    c: v.code, t: v.titre, p: v.texte, y: v.cycle, d: v.discipline, co: v.cours, px: v.prix,
    a: v.acces, h: v.h, v: v.v, m: v.duree, cta: v.cta || '', n: v.vues,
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
    libelleVues: mt.libelleVues,
  });
});

// Compteur de visionnage : appelé par la page quand une lecture a vraiment commencé
router.post('/vue', async (req, res) => {
  const code = String((req.body && req.body.code) || '').slice(0, 20);
  try {
    // Liste en cache seulement : le compteur n'attend jamais le stockage
    const compte = await mt.compterVue(prisma, { code, ip: req.ip, lesMedias: await mt.medias({ attendre: false }) });
    res.status(compte ? 204 : 202).end();
  } catch (e) {
    console.warn('[mediatheque] vue non comptée :', e.message);
    res.status(202).end();
  }
});

module.exports = router;
