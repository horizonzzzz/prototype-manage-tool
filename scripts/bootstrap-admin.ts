import 'dotenv/config';

import { prisma } from '@/lib/prisma';
import { bootstrapEnvAdmin } from '@/lib/server/admin-bootstrap';

async function main() {
  const result = await bootstrapEnvAdmin();
  console.log(JSON.stringify(result, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
