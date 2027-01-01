// Envoie dans Vercel Blob les copies web des vidéos de la médiathèque (/mediatheque).
// Fichiers attendus dans <dossier> : <CODE>_H.mp4 et/ou <CODE>_V.mp4 (copies 720p déjà préparées).
// - seulement les codes du catalogue ouverts au public et non masqués (data/mediatheque.js) : jamais
//   l'atelier réservé aux élèves-professeurs ni une vidéo à refaire ;
// - nom en ligne : eduweb/mediatheque/<CODE>_<H|V>-<suffixe aléatoire>.mp4 (aucun nom d'origine) ;
// - un fichier déjà en ligne n'est pas renvoyé (--remplacer : nouvel envoi, puis retrait de l'ancien) ;
// - débit limité (4 Mo/s par défaut, --debit=<Mo/s>) pour ne pas gêner les autres envois du poste.
// node scripts/mediatheque-envoyer.js <dossier> [--essai] [--remplacer] [--debit=4] [--seulement=CODE,CODE]
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Readable, Transform } = require('stream');
const { put, list, del } = require('@vercel/blob');
const data = require('../data/mediatheque');
const mt = require('../services/mediatheque');

const args = process.argv.slice(2);
const DOSSIER = args.find((a) => !a.startsWith('--'));
const ESSAI = args.includes('--essai');
const REMPLACER = args.includes('--remplacer');
const DEBIT = Number((args.find((a) => a.startsWith('--debit=')) || '--debit=4').split('=')[1]) * 1024 * 1024;
const SEULEMENT = ((args.find((a) => a.startsWith('--seulement=')) || '').split('=')[1] || '').split(',').filter(Boolean);
// Jamais une vidéo réservée ou masquée (à refaire, écartée) : son fichier ne part pas dans le stockage
const OUVERTS = new Set(data.VIDEOS.filter((v) => v.acces === 'P' && !v.masque).map((v) => v.code));

// Flux limité à DEBIT octets par seconde (moyenne glissante depuis le début)
function limiteur() {
  const debut = Date.now();
  let envoye = 0;
  return new Transform({
    transform(morceau, enc, suite) {
      envoye += morceau.length;
      const attente = (envoye / DEBIT) * 1000 - (Date.now() - debut);
      setTimeout(() => suite(null, morceau), Math.max(0, attente));
    },
  });
}

(async () => {
  if (!DOSSIER || !fs.existsSync(DOSSIER)) throw new Error('dossier introuvable : ' + DOSSIER);
  const fichiers = fs.readdirSync(DOSSIER).filter((f) => /^[A-Z]+(?:-[A-Z]+)?-\d{2}_[HV]\.mp4$/.test(f)).sort();
  const enLigne = [];
  let cursor;
  do { const r = await list({ prefix: mt.PREFIXE_BLOB, cursor, limit: 1000 }); enLigne.push(...r.blobs); cursor = r.hasMore ? r.cursor : null; } while (cursor);
  let total = 0, n = 0;
  for (const f of fichiers) {
    const [code, sens] = f.replace('.mp4', '').split('_');
    if (SEULEMENT.length && !SEULEMENT.includes(code)) continue;
    if (!OUVERTS.has(code)) { console.log('écarté (hors catalogue public) :', f); continue; }
    const anciens = enLigne.filter((b) => b.pathname.startsWith(`${mt.PREFIXE_BLOB}${code}_${sens}-`));
    if (anciens.length && !REMPLACER) { console.log('déjà en ligne :', f); continue; }
    const taille = fs.statSync(path.join(DOSSIER, f)).size;
    if (ESSAI) { console.log(`essai : ${f} (${(taille / 1e6).toFixed(1)} Mo)`); total += taille; n++; continue; }
    const t0 = Date.now();
    const flux = fs.createReadStream(path.join(DOSSIER, f), { highWaterMark: 256 * 1024 }).pipe(limiteur());
    const r = await put(`${mt.PREFIXE_BLOB}${code}_${sens}.mp4`, Readable.from(flux), {
      access: 'public', contentType: 'video/mp4', addRandomSuffix: true, multipart: taille > 20 * 1024 * 1024,
    });
    if (REMPLACER && anciens.length) await del(anciens.map((b) => b.url));
    total += taille; n++;
    console.log(`envoyé : ${f} (${(taille / 1e6).toFixed(1)} Mo, ${((Date.now() - t0) / 1000).toFixed(0)} s) → ${r.pathname}`);
  }
  console.log(`${ESSAI ? 'Essai : ' : ''}${n} fichier(s), ${(total / 1e6).toFixed(1)} Mo.`);
})().catch((e) => { console.error('ÉCHEC :', e.message); process.exit(1); });
