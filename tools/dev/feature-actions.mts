import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import actions from './feature-actions.json' with { type: 'json' }

export function checklist(items: Record<string, string[]> = actions) {
  const parity = readFileSync('docs/baseline/three-way-parity.md', 'utf8').split('\n')
  const evidence = readFileSync('.scratch/delivery/evidence/QA-PARITY.md', 'utf8')
  const rows = []
  for (const [prefix, count] of [
    ['IC', 17],
    ['CY', 16],
    ['JM', 16],
  ] as const) {
    for (let index = 1; index <= count; index++) {
      const id = prefix + '-' + String(index).padStart(3, '0')
      const entry = parity
        .find((line) => line.startsWith('| [' + id + ']'))
        ?.split('|')[4]
        ?.trim()
      const anchor = id.toLowerCase()
      assert(entry && evidence.includes('<a id="' + anchor + '">'), id + ' 缺入口或证据')
      const list = items[id]
      assert(list && new Set(list).size >= 2 && list.every((item) => item.trim()), id + ' 缺动作')
      for (const action of list)
        rows.push([id, entry, action, '.scratch/delivery/evidence/QA-PARITY.md#' + anchor].join('\t'))
    }
  }
  return rows
}

if (import.meta.main) console.log(checklist().join('\n'))
