// Migration n° 21 — élection AIDUS sans pièce d'identité (réforme du 5 décembre 2026)
//   Aucune pièce d'identité (ni photo, ni numéro) n'est plus enregistrée :
//   - Emargement.cni et VoteEnAttente.cni deviennent facultatives, puis INTERDITES
//     par une contrainte CHECK (« cni » IS NULL) : la base refuse toute valeur ;
//   - index unique (scrutinId, cni) supprimé ;
//   - colonnes pieceId supprimées (Emargement, VoteEnAttente) ;
//   - table ElectionPiece supprimée.
//   Sécurités : tout se fait dans UNE transaction ; la migration s'arrête sans rien changer
//   si une pièce ou un numéro de pièce est encore enregistré (aucune donnée de vote n'est touchée).
//   Les verrous de l'élection (déclencheurs) et le journal des opérations ne sont pas modifiés.
//   À appliquer APRÈS le déploiement du code sans pièce (l'ancien code lit encore ces champs).
// Usage : node scripts/migrate-elections-sans-piece.js [--verifier]   (--verifier : état seul, aucune écriture)
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DIRECT_URL || process.env.DATABASE_URL } } });
const VERIFIER = process.argv.includes('--verifier');

async function etat(db) {
  const q = (s) => db.$queryRawUnsafe(s);
  const [tablePiece] = await q(`SELECT to_regclass('"ElectionPiece"') IS NOT NULL AS existe`);
  const colonnes = await q(`SELECT table_name, column_name, is_nullable FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name IN ('Emargement', 'VoteEnAttente') AND column_name IN ('cni', 'pieceId')
    ORDER BY table_name, column_name`);
  const index = await q(`SELECT indexname FROM pg_indexes WHERE schemaname = current_schema() AND tablename = 'Emargement' AND indexdef ILIKE '%cni%'`);
  const contraintes = await q(`SELECT conname FROM pg_constraint WHERE conname IN ('Emargement_sans_piece', 'VoteEnAttente_sans_piece') ORDER BY conname`);
  const n = async (s) => Number((await q(s))[0].n);
  return {
    tablePiece: tablePiece.existe,
    pieces: tablePiece.existe ? await n(`SELECT COUNT(*)::int AS n FROM "ElectionPiece"`) : 0,
    emargements: await n(`SELECT COUNT(*)::int AS n FROM "Emargement"`),
    emargementsAvecNumero: await n(`SELECT COUNT(*)::int AS n FROM "Emargement" WHERE "cni" IS NOT NULL`),
    attentes: await n(`SELECT COUNT(*)::int AS n FROM "VoteEnAttente"`),
    attentesAvecNumero: await n(`SELECT COUNT(*)::int AS n FROM "VoteEnAttente" WHERE "cni" IS NOT NULL`),
    colonnes: colonnes.map((c) => `${c.table_name}.${c.column_name}${c.is_nullable === 'YES' ? '' : ' (obligatoire)'}`),
    index: index.map((i) => i.indexname),
    contraintes: contraintes.map((c) => c.conname),
  };
}

(async () => {
  const avant = await etat(prisma);
  console.log('ÉTAT AVANT :', JSON.stringify(avant, null, 2));
  if (avant.pieces || avant.emargementsAvecNumero || avant.attentesAvecNumero) {
    throw new Error('des pièces ou des numéros de pièce sont encore enregistrés : migration arrêtée, rien n’a été modifié');
  }
  if (VERIFIER) { console.log('Mode --verifier : aucune modification.'); return prisma.$disconnect(); }

  const utilisateurs = await prisma.user.count();
  await prisma.$transaction(async (tx) => {
    const sql = (s) => tx.$executeRawUnsafe(s);
    // Re-vérification dans la transaction (verrou sur les tables concernées)
    await sql(`LOCK TABLE "Emargement", "VoteEnAttente" IN SHARE ROW EXCLUSIVE MODE`);
    const e = await etat(tx);
    if (e.pieces || e.emargementsAvecNumero || e.attentesAvecNumero) throw new Error('pièce enregistrée entre-temps : migration annulée');

    await sql(`ALTER TABLE "Emargement" ALTER COLUMN "cni" DROP NOT NULL`);
    await sql(`ALTER TABLE "VoteEnAttente" ALTER COLUMN "cni" DROP NOT NULL`);
    await sql(`DROP INDEX IF EXISTS "Emargement_scrutinId_cni_key"`);
    await sql(`ALTER TABLE "Emargement" DROP COLUMN IF EXISTS "pieceId"`);
    await sql(`ALTER TABLE "VoteEnAttente" DROP COLUMN IF EXISTS "pieceId"`);
    await sql(`ALTER TABLE "Emargement" DROP CONSTRAINT IF EXISTS "Emargement_sans_piece"`);
    await sql(`ALTER TABLE "Emargement" ADD CONSTRAINT "Emargement_sans_piece" CHECK ("cni" IS NULL)`);
    await sql(`ALTER TABLE "VoteEnAttente" DROP CONSTRAINT IF EXISTS "VoteEnAttente_sans_piece"`);
    await sql(`ALTER TABLE "VoteEnAttente" ADD CONSTRAINT "VoteEnAttente_sans_piece" CHECK ("cni" IS NULL)`);
    await sql(`DROP TABLE IF EXISTS "ElectionPiece"`);
    // Contrôle de l'état final DANS la transaction : en cas d'écart, tout est annulé (ROLLBACK)
    const fin = await etat(tx);
    if (fin.tablePiece || fin.colonnes.some((c) => /pieceId|obligatoire/.test(c)) || fin.index.length || fin.contraintes.length !== 2) {
      throw new Error('état final inattendu : migration annulée, rien n’a été modifié');
    }
    if (fin.emargements !== e.emargements || fin.attentes !== e.attentes) throw new Error('émargements ou votes en attente modifiés : migration annulée');
  }, { timeout: 30000, maxWait: 10000 });

  // Migration validée : simple relevé (la plateforme reste en ligne, ces nombres peuvent bouger)
  const apres = await etat(prisma);
  console.log('ÉTAT APRÈS :', JSON.stringify(apres, null, 2));
  console.log('Utilisateurs AVANT :', utilisateurs, '— APRÈS :', await prisma.user.count());
  console.log(`OK : élection sans pièce d'identité (${apres.emargements} émargement(s) intact(s)).`);
  await prisma.$disconnect();
})().catch(async (e) => { console.error('ÉCHEC :', e.message); await prisma.$disconnect(); process.exit(1); });
