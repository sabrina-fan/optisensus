import { Lang, parse } from '@ast-grep/napi'
import { createHash } from 'node:crypto'
import { checklist } from './feature-actions.mts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

type Entry = Record<string, string> & { id: string; fix: string; anchor: string }

export function checkDefects(entries: Entry[], platform?: string) {
  assert.ok(entries.length, '缺陷索引为空')
  const seen = new Set<string>()
  for (const entry of entries) {
    for (const key of ['id', 'module', 'fix', 'trigger', 'cause', 'impact', 'related', 'red', 'green']) {
      assert.ok(typeof entry[key] === 'string' && entry[key].trim(), entry.id + ' 缺少 ' + key)
    }
    assert.match(entry.id, /^REG-\d{3,}$/)
    assert(!seen.has(entry.id), '编号重复 ' + entry.id)
    seen.add(entry.id)
    assert.match(entry.fix, /^[a-f0-9]{8,40}$/)
    checkTest(entry, platform)
  }
}

function checkTest(entry: Entry, platform?: string) {
  if (!entry.test) {
    for (const field of ['reason', 'steps', 'expected']) {
      assert(entry[field]?.trim(), entry.id + ' 缺少人工复验依据 ' + field)
    }
    return
  }
  assert.match(entry.test, /^(apps|tools|contracts|infrastructure|platform|modules|packages)\/[\w./-]+$/)
  assert(!entry.test.includes('..') && entry.anchor?.trim(), entry.id + ' 缺少用例定位')
  const provider = entry.test.startsWith('platform/')
  if (provider && !platform) return
  const file = provider ? resolve(platform!, entry.test.slice('platform/'.length)) : entry.test
  const cases = testCases(file)
  if (cases.some((item) => item.title.includes(entry.anchor))) return
  const renamed = cases.filter((item) => caseDigest(entry.anchor, item.body) === entry.caseDigest)
  assert(renamed.length === 1, entry.id + ' 用例已失效 ' + file)
  console.warn(entry.id + ' 用例改名，请更新登记标题：' + renamed[0]!.title)
}

// 仅在标题失配时用已登记的同一用例内容辨认改名。
function caseDigest(anchor: string, body: string) {
  return createHash('sha256').update(anchor).update('\0').update(body).digest('hex')
}
function testCases(file: string) {
  const root = parse(Lang.TypeScript, readFileSync(file, 'utf8')).root()
  const cases = []
  for (const call of root.findAll({ rule: { kind: 'call_expression' } })) {
    const fn = call.field('function')?.text() ?? ''
    if (!/^(?:test|it)(?:$|\.each\()/.test(fn)) continue
    const args = call
      .field('arguments')
      ?.children()
      .filter((child) => child.isNamed() && child.kind() !== 'comment')
    if (!args || args.length < 2) continue
    const title = args[0]!.text()
    cases.push({
      title: title.slice(1, -1),
      body:
        fn +
        args
          .slice(1)
          .map((arg) => arg.text())
          .join(','),
    })
  }
  return cases
}

export function checkIndex(platform?: string) {
  const entries: unknown = JSON.parse(readFileSync('tools/dev/defects.json', 'utf8'))
  assert(Array.isArray(entries))
  checkDefects(entries as Entry[], platform)
  const ids = new Set((entries as Entry[]).map((entry) => entry.id))
  for (let number = 1; number <= 12; number++) {
    const id = 'REG-' + String(number).padStart(3, '0')
    assert(ids.has(id), '缺失历史回归 ' + id)
  }
}
if (import.meta.main) {
  checkIndex(process.argv[2])
  checklist()
}
