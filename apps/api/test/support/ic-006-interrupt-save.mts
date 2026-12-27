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
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readMutations(): Record<string, unknown>[] {
  const values: unknown = JSON.parse(process.env.IC006_MUTATIONS ?? '[]')
  if (!Array.isArray(values) || !values.every(isObject)) throw new Error('故障参数不合法')
  return values
}

const mutations = readMutations()
api.CanvasDatabaseService.prototype.store = async function (this: CanvasDatabaseService) {
  const store = await original.call(this)
  return {
    ...store,
    saveDocument(input, onSaved) {
      if (process.env.IC006_INTERRUPT === 'before') {
        writeSync(2, 'IC006_TEST_INTERRUPTED_BEFORE_SAVE\n')
        process.exit(86)
      }
      if (!onSaved) throw new Error('未进入绑定事务')
      return store.saveDocument(input, async (tx) => {
        const patch = mutations.shift()
        if (patch) {
          await onSaved({
            $queryRaw(query, payload) {
              const record: unknown = JSON.parse(String(payload))
              if (!isObject(record)) throw new Error('绑定记录不合法')
              return tx.$queryRaw(query, JSON.stringify({ ...record, ...patch }))
            },
          })
          throw new Error('异常参数未被拒绝')
        }
        await onSaved(tx)
        writeSync(2, 'IC006_TEST_INTERRUPTED_BEFORE_COMMIT\n')
        process.exit(86)
      })
    },
  }
}
