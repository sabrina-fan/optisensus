import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'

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

// 只解析显式选择的 API 模块，调用方仍以源码声明做静态检查。
export function useCompiledApi() {
  const root = process.env.OPTISENSUS_MIGRATION_BUILD
  assert(
    root && /^apps\/api\/\.cache\/migration-[\w-]+$/u.test(root),
    '请通过 pnpm migration:verify 运行含装饰器的适配器',
  )
  const dir = pathToFileURL(root + '/')
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL && specifier.startsWith('.') && specifier.endsWith('.ts')) {
        const url = new URL(specifier, context.parentURL)
        if (url.href.startsWith(api)) {
          const path = url.href.slice(api.length, -3) + '.js'
          return nextResolve(new URL(path, dir).href, context)
        }
      }
      return nextResolve(specifier, context)
    },
  })
}

export function assertRecord(value: unknown): asserts value is Record<string, unknown> {
  assert(value !== null && typeof value === 'object' && !Array.isArray(value), '需要键值对象')
}

export function jsonObject(text: string) {
  const value: unknown = JSON.parse(text)
  assertRecord(value)
  return value
}

export async function runAdapter<Input>(evaluate: (input: Input) => unknown) {
  const inputs: unknown = JSON.parse(readFileSync(0, 'utf8'))
  assert(Array.isArray(inputs), '适配器需要 JSON 数组')
  const results: unknown[] = []
  for (const input of inputs) results.push(await evaluate(input))
  const output = JSON.stringify(results, (key, value: unknown) => {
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
