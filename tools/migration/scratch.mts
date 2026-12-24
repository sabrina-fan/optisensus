import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { output } from './contracts.mts'
export function scratch(t: TestContext) {
  mkdirSync(output, { recursive: true })
  const dir = mkdtempSync(join(output, 'test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return join(dir, 'example.mts')
}
