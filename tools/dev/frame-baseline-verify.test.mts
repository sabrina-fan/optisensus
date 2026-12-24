import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const cliPath = fileURLToPath(new URL('./frame-baseline-verify.mts', import.meta.url))

function copyProviderContracts(dir: string) {
  for (const name of ['mp-003', 'mp-003-v2', 'mp-003-v3']) {
    mkdirSync(join(dir, 'contracts', name), { recursive: true })
    copyFileSync(join('contracts', name, 'openapi.json'), join(dir, 'contracts', name, 'openapi.json'))
  }
}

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
    copyProviderContracts(dir)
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

const cliSourceFiles = [
  'tools/dev/frame-baseline-verify.mts',
  'tools/dev/contract-files.mts',
  'tools/frame-baseline/fixtures.mts',
  'tools/frame-baseline/frame-checks.mts',
  'tools/frame-baseline/frame-oracle.mts',
  'tools/frame-baseline/gaps.mts',
  'tools/frame-baseline/observations.mts',
  'tools/frame-baseline/receipt-checks.mts',
  'tools/frame-baseline/receipts.mts',
  'tools/frame-baseline/tables.mts',
]

function withCliWorkspace(check: (paths: { root: string; provider: string; out: string }) => void) {
  const base = mkdtempSync(join(tmpdir(), 'frame-cli-'))
  const root = join(base, 'repo')
  const provider = join(base, 'provider')
  const out = join(base, 'out')
  try {
    for (const rel of [
      ...cliSourceFiles,
      '.scratch/cy-007-frame/frame-observations.csv',
      'references/CY-Studio/app/web/task-codex.js',
    ]) {
      mkdirSync(dirname(join(root, rel)), { recursive: true })
      copyFileSync(rel, join(root, rel))
    }
    for (const name of ['mp-003', 'mp-003-v2', 'mp-003-v3']) {
      for (const dir of [root, provider]) {
        mkdirSync(join(dir, 'contracts', name), { recursive: true })
        for (const file of ['openapi.json', 'pin.json'])
          copyFileSync(join('contracts', name, file), join(dir, 'contracts', name, file))
      }
    }
    symlinkSync(resolve('node_modules'), join(root, 'node_modules'), 'junction')
    check({ root, provider, out })
  } finally {
    rmSync(join(root, 'node_modules'), { force: true })
    rmSync(base, { recursive: true, force: true })
  }
}

function runCli(root: string, args: string[]) {
  return spawnSync(process.execPath, [join(root, 'tools/dev/frame-baseline-verify.mts'), ...args], {
    cwd: root,
    encoding: 'utf8',
    timeout: 30000,
  })
}

test('从其他目录调用 CLI 仍读取仓库固定输入，并解析调用目录的相对参数', () => {
  const base = mkdtempSync(join(tmpdir(), 'frame-cwd-'))
  try {
    copyProviderContracts(join(base, 'provider'))
    const cwd = join(base, 'cwd')
    mkdirSync(cwd, { recursive: true })
    const result = spawnSync(
      process.execPath,
      [cliPath, '--provider-platform', '../provider', '--out', '../out'],
      { cwd, encoding: 'utf8', timeout: 30000 },
    )
    expect(result.status).toBe(0)
    expect(result.stderr).toBe('')
    const report = JSON.parse(readFileSync(join(base, 'out', 'report.json'), 'utf8'))
    expect(report.summary.ok).toBe(true)
    expect(report.provenance.frameObservationsCsvSha256InRepoMatchesArchive).toBe(true)
    expect(report.provenance.scriptSha256InRepoMatchesArchive).toBe(true)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('CLI 拒绝缺参和未知参数，不在当前目录静默写报告', () => {
  withCliWorkspace(({ root, provider, out }) => {
    const missingOut = runCli(root, ['--provider-platform', provider, '--out'])
    expect(missingOut.status).not.toBe(0)
    expect(missingOut.stderr).toContain('--out')
    expect(existsSync(join(root, 'report.json'))).toBe(false)
    expect(existsSync(join(root, 'report.md'))).toBe(false)

    const missingProvider = runCli(root, ['--out', out, '--provider-platform'])
    expect(missingProvider.status).not.toBe(0)
    expect(missingProvider.stderr).toContain('--provider-platform')
    expect(existsSync(join(out, 'report.json'))).toBe(false)

    const flagAsValue = runCli(root, ['--out', '--provider-platform', provider])
    expect(flagAsValue.status).not.toBe(0)
    expect(flagAsValue.stderr).toContain('--out')
    expect(existsSync(join(root, '--provider-platform'))).toBe(false)

    const unknown = runCli(root, ['--provider-platform', provider, '--out', out, '--bogus'])
    expect(unknown.status).not.toBe(0)
    expect(unknown.stderr).toContain('未知参数')
    expect(existsSync(join(out, 'report.json'))).toBe(false)
  })
})

test('帧观测 CSV 摘要按固定基线比对，篡改时失败', () => {
  withCliWorkspace(({ root, provider, out }) => {
    const ok = runCli(root, ['--provider-platform', provider, '--out', out])
    expect(ok.status).toBe(0)
    const report = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'))
    expect(report.provenance.frameObservationsCsvSha256InRepoMatchesArchive).toBe(true)
    expect(report.summary.ok).toBe(true)

    const csvPath = join(root, '.scratch/cy-007-frame/frame-observations.csv')
    writeFileSync(
      csvPath,
      readFileSync(csvPath, 'utf8').replace(
        '47873159ce92f468f826e299257c7ec53e1c2f10bfab2ec00f47a599e6583ffd',
        '0'.repeat(64),
      ),
    )
    const badOut = join(out, 'tampered')
    const bad = runCli(root, ['--provider-platform', provider, '--out', badOut])
    expect(bad.status).toBe(1)
    const badReport = JSON.parse(readFileSync(join(badOut, 'report.json'), 'utf8'))
    expect(badReport.provenance.frameObservationsCsvSha256InRepoMatchesArchive).toBe(false)
    expect(badReport.summary.ok).toBe(false)
  })
})

test('0.1.0 契约漂移同样保留差异并返回非零退出码', () => {
  withProvider((dir) => {
    const path = join(dir, 'contracts/mp-003/openapi.json')
    const doc = JSON.parse(readFileSync(path, 'utf8'))
    doc.info.version = '0.1.1'
    writeFileSync(path, JSON.stringify(doc))
    const result = runReport(dir)
    expect(result.status).toBe(1)
    expect(JSON.parse(result.stdout).ok).toBe(false)
    const report = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'))
    expect(report.receipts.contract010.differences).toContainEqual({
      field: 'info.version',
      local: '0.1.0',
      provider: '0.1.1',
    })
  })
})
