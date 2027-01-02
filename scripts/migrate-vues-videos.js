// Migration ADDITIVE n° 22 — statistiques des vues de la médiathèque (demande de l'utilisateur, 2 janvier 2027 ;
// création de la table autorisée par l'utilisateur le même jour : « Oui, crée la table »)
//   Table "VueVideo" : une ligne par vue comptée (code, date, secondes regardées, secondes distinctes vues, durée, pays, appareil,
//   format, arrivée, genre et rôle du compte connecté). Ni adresse IP ni nom.
//   Aucune table existante n'est modifiée ; les compteurs SiteStat « video:* » restent tels quels.
//   Peut être appliquée avant ou après le déploiement : sans la table, le code compte les vues sans détail.
// Usage : node scripts/migrate-vues-videos.js [--verifier]   (--verifier : état seul, aucune écriture)
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DIRECT_URL || process.env.DATABASE_URL } } });
const VERIFIER = process.argv.includes('--verifier');

async function etat(db) {
  const q = (s) => db.$queryRawUnsafe(s);
  const [t] = await q(`SELECT to_regclass('"VueVideo"') IS NOT NULL AS existe`);
  const colonnes = t.existe ? await q(`SELECT column_name, data_type, is_nullable FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'VueVideo' ORDER BY ordinal_position`) : [];
  const index = t.existe ? await q(`SELECT indexname FROM pg_indexes WHERE schemaname = current_schema() AND tablename = 'VueVideo' ORDER BY indexname`) : [];
  const [c] = await q(`SELECT COUNT(*)::int AS n FROM "SiteStat" WHERE "id" LIKE 'video:%'`);
  return {
    table: t.existe,
    colonnes: colonnes.map((x) => `${x.column_name} ${x.data_type}${x.is_nullable === 'YES' ? '' : ' NOT NULL'}`),
    index: index.map((i) => i.indexname),
    compteursVideo: c.n,
  };
}

(async () => {
  const avant = await etat(prisma);
  console.log('ÉTAT AVANT :', JSON.stringify(avant, null, 2));
  if (VERIFIER) { console.log('Mode --verifier : aucune modification.'); return prisma.$disconnect(); }

  await prisma.$transaction(async (tx) => {
    const sql = (s) => tx.$executeRawUnsafe(s);
    await sql(`CREATE TABLE IF NOT EXISTS "VueVideo" (
      "id" TEXT NOT NULL,
      "code" TEXT NOT NULL,
      "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "secondes" INTEGER NOT NULL DEFAULT 0,
      "couvert" INTEGER NOT NULL DEFAULT 0,
      "duree" INTEGER NOT NULL DEFAULT 0,
      "pays" TEXT,
      "appareil" TEXT,
      "format" TEXT,
      "source" TEXT,
      "genre" TEXT,
      "role" TEXT,
      CONSTRAINT "VueVideo_pkey" PRIMARY KEY ("id")
    )`);
    await sql(`CREATE INDEX IF NOT EXISTS "VueVideo_creeLe_idx" ON "VueVideo"("creeLe")`);
    await sql(`CREATE INDEX IF NOT EXISTS "VueVideo_code_idx" ON "VueVideo"("code")`);
    const fin = await etat(tx);
    if (!fin.table || fin.colonnes.length !== 12 || !fin.index.includes('VueVideo_creeLe_idx') || !fin.index.includes('VueVideo_code_idx')) {
      throw new Error('état final inattendu : migration annulée, rien n’a été modifié');
    }
  }, { timeout: 30000, maxWait: 10000 });

  console.log('ÉTAT APRÈS :', JSON.stringify(await etat(prisma), null, 2));
  console.log('OK : table VueVideo prête (statistiques des vues de la médiathèque).');
  await prisma.$disconnect();
})().catch(async (e) => { console.error('ÉCHEC :', e.message); await prisma.$disconnect(); process.exit(1); });
