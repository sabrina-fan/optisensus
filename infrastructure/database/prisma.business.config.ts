import { defineConfig } from 'prisma/config'

export default defineConfig({
  schema: 'prisma/business/schema.prisma',
  migrations: { path: 'prisma/business/migrations' },
  datasource: { url: process.env.OPTISENSUS_BUSINESS_MIGRATION_URL ?? '' },
})
