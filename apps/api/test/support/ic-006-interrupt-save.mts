// Only preloaded in the disposable API child. Interrupt the write at the canvas
// storage boundary so neither exception handling nor shutdown cleanup can run.
import 'reflect-metadata'
import { writeSync } from 'node:fs'
import type { CanvasDatabaseService } from '../../src/canvas-database.service.ts'

if (
  process.env.OPTISENSUS_SERVICE_JWT_ENVIRONMENT !== 'test' ||
  process.env.OPTISENSUS_API_HOST !== '127.0.0.1'
) {
  throw new Error('仅允许本机隔离测试 API 注入故障')
}
const entry = new URL('../../dist/canvas-database.service.js', import.meta.url)
const api = (await import(entry.href)) as { CanvasDatabaseService: typeof CanvasDatabaseService }
const original = Reflect.get(api.CanvasDatabaseService.prototype, 'store')
api.CanvasDatabaseService.prototype.store = async function (this: CanvasDatabaseService) {
  const store = await original.call(this)
  return {
    ...store,
    saveDocument() {
      writeSync(2, 'IC006_TEST_INTERRUPTED_BEFORE_SAVE\n')
      process.exit(86)
    },
  }
}
