import { globSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { expect, test } from 'vitest'
import { readInventory } from './business-api.mts'

const root = 'apps/web/lib/business-api'
const domains = ['ic', 'cy', 'jm', 'shared']
const source = (path: string) => readFileSync(path, 'utf8')

test('每个功能编号都有唯一的 API 清单，待定功能不生成接口', () => {
  const ids = Array.from(
    source('docs/Optisensus.md').matchAll(/^\| ((?:IC|JM|CY|SH|PL)-\d+) \|/gmu),
    (match) => match[1] ?? '',
  )
  const actual = domains.flatMap((domain) => {
    const inventory = readInventory(domain)
    for (const [id, names] of Object.entries(inventory)) {
      if (/^CY-0(?:1[789]|20)$/u.test(id)) expect(names).toEqual([])
      expect(new Set(names).size, id).toBe(names.length)
    }
    return Object.keys(inventory)
  })
  expect(actual.sort()).toEqual(ids.sort())
})

test('浏览器业务入口覆盖三个工作台与公共客户端', () => {
  const modules = domains.flatMap((domain) =>
    Array.from(source(root + '/' + domain + '.ts').matchAll(/from ['"]([^'"]+)['"]/gu), (match) =>
      resolve(root, match[1] ?? ''),
    ),
  )
  const clients = globSync('apps/web/{lib,app}/**/*-client.ts')
  const serverActionHelper = 'apps/web/app/admin/roles/workflow-budget-client.ts'
  const missing = clients.filter((path) => {
    if (path === serverActionHelper || modules.includes(resolve(path))) return false
    const lines = source(path).trim().split('\n').filter(Boolean)
    return !lines.every((line) => {
      if (line.startsWith('export type ')) return true
      const target = /^export (?:\*|\{[^}]+\}) from '([^']+)'$/u.exec(line)?.[1]
      return target && modules.includes(resolve(dirname(path), target))
    })
  })
  expect(missing).toEqual([])
})
