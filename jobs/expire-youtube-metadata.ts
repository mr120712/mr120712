// biome-ignore lint/style/noRestrictedImports: standalone cron job (polsia.toml [[crons]]) run with node in a fresh checkout, outside Next: it needs its own client, not the @/lib/db singleton.
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const expired = await prisma.userMusicCollectionItem.deleteMany({
    where: { source: 'youtube', expiresAt: { lte: new Date() } },
  });
  process.stdout.write(`Elementi YouTube scaduti rimossi: ${expired.count}\n`);
}

main()
  .catch(() => {
    process.stderr.write('Pulizia metadati YouTube non riuscita.\n');
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
