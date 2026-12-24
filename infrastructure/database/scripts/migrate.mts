import { migrateAll } from '../src/index.mts'

const result = await migrateAll(process.env)
process.stdout.write(`auth: ${result.auth}\nbusiness: ${result.business}\n`)
