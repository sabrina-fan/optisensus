import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'

// 生产 API 编译时会生成同名 .js，离线验收直接运行当前树的 TypeScript。
const api = new URL('../../apps/api/src/', import.meta.url).href
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.startsWith(api) && specifier.startsWith('.') && specifier.endsWith('.js')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context)
    }
    return nextResolve(specifier, context)
  },
})

export async function runAdapter<Input>(evaluate: (input: Input) => unknown) {
  const inputs: unknown = JSON.parse(readFileSync(0, 'utf8'))
  assert(Array.isArray(inputs), '适配器需要 JSON 数组')
  const results: unknown[] = []
  for (const input of inputs) results.push(await evaluate(input))
  const output = JSON.stringify(results, (key, value) => {
    if (
      (typeof value === 'number' && !Number.isFinite(value)) ||
      ['undefined', 'function', 'symbol'].includes(typeof value)
    ) {
      throw new TypeError('新版对照值无法无损序列化，字段 ' + key)
    }
    return value
  })
  process.stdout.write(output + '\n')
}
