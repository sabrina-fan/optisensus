import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'vitest'
import { baseline, freshReport } from './api-guard-baseline.mts'

test('固定已复核原版，拒绝调用方传入分支或自备报告', () => {
  assert.equal(baseline, 'b52e2b2e916b6e1be9987d35561108369cc54822')
  const result = spawnSync(
    process.execPath,
    [resolve('tools/dev/api-guard.mts'), '55000cf65', '.cache/business-api'],
    { encoding: 'utf8', timeout: 10000 },
  )
  assert.equal(result.status, 1)
  assert.match(result.stderr, /不能传入对照版本或缓存/u)
}, 15000)

test('无缓存首跑和旧报告重跑均要求本次生成完整证据', () => {
  const root = mkdtempSync(join(tmpdir(), 'api-guard-'))
  try {
    mkdirSync(join(root, 'tools/dev'), { recursive: true })
    const tool = join(root, 'tools/dev/business-api.mts')
    writeFileSync(
      tool,
      `
      import { mkdirSync, writeFileSync } from 'node:fs'
      mkdirSync('.cache/business-api',{recursive:true})
      for(const name of ['coverage','evidence'])
        writeFileSync('.cache/business-api/'+name+'.json','{}',{flag:'wx'})
    `,
    )
    const dir = freshReport(root)
    writeFileSync(join(dir, 'coverage.json'), 'stale')
    assert.equal(readFileSync(join(freshReport(root), 'coverage.json'), 'utf8'), '{}')
    writeFileSync(tool, '// 无产物')
    assert.throws(() => freshReport(root), /缺少本次报告/u)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
