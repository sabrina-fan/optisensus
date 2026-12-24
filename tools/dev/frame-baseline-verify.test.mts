import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'

function runReport(dir: string, provider = dir) {
  return spawnSync(
    process.execPath,
    ['tools/dev/frame-baseline-verify.mts', '--provider-platform', provider, '--out', dir],
    { encoding: 'utf8', timeout: 30000 },
  )
}

function withProvider(check: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'frame-baseline-'))
  try {
    for (const name of ['mp-003', 'mp-003-v2']) {
      const target = join(dir, 'contracts', name)
      mkdirSync(target, { recursive: true })
      copyFileSync(join('contracts', name, 'openapi.json'), join(target, 'openapi.json'))
    }
    check(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('两版契约任一发生漂移都保留差异并返回非零退出码', () => {
  withProvider((dir) => {
    const path = join(dir, 'contracts/mp-003-v2/openapi.json')
    const doc = JSON.parse(readFileSync(path, 'utf8'))
    doc.info.version = '0.2.1'
    writeFileSync(path, JSON.stringify(doc))
    const result = runReport(dir)
    expect(result.status).toBe(1)
    expect(JSON.parse(result.stdout).ok).toBe(false)
    const report = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'))
    expect(report.receipts.contract020.differences).toContainEqual({
      field: 'info.version',
      local: '0.2.0',
      provider: '0.2.1',
    })
  })
})

test('离线核验 CLI 公开入口生成回执与独立帧表对照报告', () => {
  withProvider((dir) => {
    const { status, stdout } = runReport(dir)
    expect(status).toBe(0)
    const summary = JSON.parse(stdout)
    expect(summary.ok).toBe(true)
    const report = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'))
    expect(report.receipts.contract010.sha256).toBe(
      '1d9466932d9f5bd00bc6104e1d1150226799fdeaf2e0f1af96f4c3441598a512',
    )
    expect(report.receipts.contract010.differences).toEqual([])
    expect(
      report.receipts.gaps010.filter((g: { present: boolean }) => g.present).map((g: { id: string }) => g.id),
    ).toContain('integer-timeMs-precision')
    expect(report.frames.observations41.group1).toMatchObject({
      count: 21,
      byRequestHit: 21,
      playerReadbackPresent: 0,
    })
    expect(report.frames.observations41.group2).toMatchObject({
      count: 20,
      byPlayerReadbackHit: 20,
      byRequestHit: 19,
      bySavedSecondsHit: 18,
    })
    expect(report.frames.seek709Evidence.warning).toContain('请求与回读不一致')
    expect(report.frames.cases.every((c: { pass: boolean }) => c.pass)).toBe(true)
    expect(report.receipts.cases.every((c: { pass: boolean }) => c.pass)).toBe(true)
    expect(report.receipts.offlineTemplate.actualPtsAndTimeBase).toBe('未知')
    expect(readFileSync(join(dir, 'report.md'), 'utf8')).toContain('FRAME-01')
  })
})

test('双仓核验拒绝将消费端目录当作中台', () => {
  withProvider((dir) => {
    const result = runReport(dir, '.')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('不能与消费端为同一文件')
  })
})
