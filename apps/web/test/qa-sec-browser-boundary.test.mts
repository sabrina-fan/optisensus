import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const webRoot = fileURLToPath(new URL('..', import.meta.url))
const SOURCE_EXTENSIONS = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/u

const FORBIDDEN_BROWSER_MARKERS = [
  /OPTISENSUS_SERVICE_JWT_PRIVATE_KEY/u,
  /OPTISENSUS_PLATFORM_ADMIN_JWT_PRIVATE_KEY/u,
  /OPTISENSUS_SESSION_SECRET/u,
  /OPTISENSUS_ADMIN_TOKEN/u,
  /OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN/u,
  /PLATFORM_MODEL_CREDENTIAL_KEY/u,
  /TC_PLATFORM_BASE_URL/u,
  /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/u,
  /NEXT_PUBLIC_[A-Z0-9_]*(?:SECRET|TOKEN|KEY|PASSWORD)/u,
  /https?:\/\/(?:127\.0\.0\.1:4000|airesp\.tongchongpet\.cn)/u,
]

function sourceFiles(directory: string): string[] {
  if (!existsSync(directory)) return []
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    if (!entry.isFile() || !SOURCE_EXTENSIONS.test(entry.name)) return []
    return statSync(path).isFile() ? [path] : []
  })
}

test('浏览器侧网页源码和静态入口不携带服务密钥、平台管理私钥或平台直连地址', () => {
  const files = ['app', 'lib', 'public'].flatMap((directory) => sourceFiles(join(webRoot, directory)))
  assert.ok(files.length > 0, '应扫描到网页源码')
  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    const path = relative(webRoot, file)
    for (const marker of FORBIDDEN_BROWSER_MARKERS) {
      assert.ok(!marker.test(source), `${path} 不得包含浏览器禁止标记 ${marker}`)
    }
  }
})

test('浏览器侧源码只使用同源 /api 路径，不出现平台直连基地址配置', () => {
  const files = ['app', 'lib'].flatMap((directory) => sourceFiles(join(webRoot, directory)))
  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    const path = relative(webRoot, file)
    assert.ok(!/TC_PLATFORM|PLATFORM_SERVICE_JWT|platform\.base/i.test(source), path)
  }
  const apiBase = readFileSync(join(webRoot, 'lib/api-base.ts'), 'utf8')
  assert.ok(!apiBase.includes('PRIVATE_KEY'))
  assert.ok(!apiBase.includes('SERVICE_JWT'))
})
