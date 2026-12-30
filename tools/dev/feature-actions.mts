import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import actions from './feature-actions.json' with { type: 'json' }

function matrixEntries() {
  const parity = readFileSync('docs/baseline/three-way-parity.md', 'utf8').split('\n')
  const entries = new Map<string, string>()
  for (const row of parity) {
    const columns = row.split('|')
    const id = columns[1]?.trim().match(/^\[((?:IC|CY|JM)-\d{3})\]/)?.[1]
    if (id) entries.set(id, columns[4]?.trim() ?? '')
  }
  return entries
}

export function checklist(items: Record<string, string[]> = actions) {
  const entries = matrixEntries()
  const evidence = readFileSync('.scratch/delivery/evidence/QA-PARITY.md', 'utf8')
  const rows = []
  for (const [prefix, count] of [
    ['IC', 17],
    ['CY', 16],
    ['JM', 16],
  ] as const) {
    for (let index = 1; index <= count; index++) {
      const id = prefix + '-' + String(index).padStart(3, '0')
      const entry = entries.get(id)
      const anchor = id.toLowerCase()
      assert(entry && evidence.includes('<a id="' + anchor + '">'), id + ' 缺入口或证据')
      const list = items[id]
      assert(
        list && list.length > 0 && new Set(list).size === list.length && list.every((item) => item.trim()),
        id + ' 缺动作',
      )
      for (const action of list)
        rows.push([id, entry, action, '.scratch/delivery/evidence/QA-PARITY.md#' + anchor].join('\t'))
    }
  }
  return rows
}

if (import.meta.main) console.log(checklist().join('\n'))
