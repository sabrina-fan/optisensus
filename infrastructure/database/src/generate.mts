import { runPrisma } from './exec.mts'

export async function generateClients(): Promise<void> {
  await runPrisma(['generate', '--config', 'prisma.auth.config.ts'])
  await runPrisma(['generate', '--config', 'prisma.business.config.ts'])
}
