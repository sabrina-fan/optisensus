import { spawnSync } from 'node:child_process'
import { expect, test } from 'vitest'
import { parseTemplateSnapshot } from '../../apps/api/src/templates/snapshot.ts'
import { inventoryCyTemplates } from './cy-template-legacy.mts'

const scope = { workspaceId: 'private-workspace', ownerNamespace: 'private-namespace', workbench: 'cy' }
const entryId = 'bnd_78b880b6-216e-49bd-9710-c51b22166179'
const label = 'OPUS-X · v1'
const style = {
  entryId: null,
  name: 'private-title',
  library: 'opus',
  kind: 'style',
  family: '漫画',
  note: 'private-note',
}
const legacy = {
  style,
  cover: { source: 'hub-example', label },
  preview: null,
  authorization: {
    status: 'authorized',
    scope: 'CY 随包风格 · ' + label,
    licenseId: entryId,
    expiresAt: null,
  },
}
const templateId = 'tpl_01'
const versionId = 'tmv_01'
const started = '2026-01-01T00:00:00.000Z'
const createdAt = '2026-01-02T00:00:00.000Z'
const ended = '2026-01-03T00:00:00.000Z'
function bundle(status = 'active') {
  return {
    id: 'a'.repeat(64),
    source: 'cy',
    workbench: 'cy',
    version: 1,
    status,
    createdAt: started,
    withdrawnAt: status === 'withdrawn' ? ended : null,
  }
}
function entry() {
  return {
    id: entryId,
    batchId: bundle().id,
    workbench: 'cy',
    kind: 'cy-style',
    ownerUserId: null,
    sourceKey: 'OPUS-X',
    title: style.name,
    payload: { kind: 'style', library: 'opus', family: '漫画', note: style.note },
  }
}
function version(snapshot: unknown, n = 1) {
  return {
    id: n === 1 ? versionId : 'tmv_02',
    templateId,
    version: n,
    createdAt,
    ...parseTemplateSnapshot(snapshot),
  }
}
function input(snapshot: unknown = legacy, status = 'active') {
  const batches = [bundle(status)]
  if (status === 'superseded') batches.push({ ...bundle(), id: 'b'.repeat(64), version: 2, createdAt: ended })
  return {
    format: 'cy-template-legacy-v1',
    complete: true,
    scope,
    counts: { templates: 1, versions: 1, batches: batches.length, entries: 1, copies: 0 },
    templates: [{ ...scope, id: templateId, kind: 'editing-style', latestVersion: 1 }],
    versions: [version(snapshot)],
    batches,
    entries: [entry()],
    copies: [] as Record<string, unknown>[],
  }
}
function cli(text: string, args: string[] = []) {
  return spawnSync(process.execPath, ['tools/dev/cy-template-legacy.mts', ...args], {
    input: text,
    encoding: 'utf8',
    timeout: 10000,
  })
}
test.each(['active', 'withdrawn', 'superseded'])('CY-009 %s 只标记候选并阻断，保留修改链', (status) => {
  const data = input(legacy, status)
  data.templates[0]!.latestVersion = 2
  data.versions.push(version({ edited: true }, 2))
  data.counts.versions++
  const result = inventoryCyTemplates(data)
  expect(result.status).toBe('blocked')
  expect(result.findings).toMatchObject([
    { classification: 'legacy_candidate', batchStatus: status },
    { classification: 'review_lineage' },
  ])
  expect(inventoryCyTemplates({ ...data, versions: data.versions.toReversed() })).toEqual(result)
})
test('无发布无模板允许升级，普通同名和单个提示不触发归属', () => {
  const empty = {
    ...input(),
    counts: { templates: 0, versions: 0, batches: 0, entries: 0, copies: 0 },
    templates: [],
    versions: [],
    entries: [],
    batches: [],
  }
  expect(cli(JSON.stringify(empty)).status).toBe(0)
  for (const snapshot of [
    { ...legacy, authorization: { ...legacy.authorization, licenseId: 'local', scope: '自建' } },
    {
      ...legacy,
      cover: { source: 'source', label: 'other' },
      authorization: { ...legacy.authorization, scope: 'local' },
    },
    { versionId: 'wrong', bundleEntryId: entryId, snapshot: legacy },
    { style, name: label },
  ]) {
    const result = inventoryCyTemplates(input(snapshot, 'withdrawn'))
    expect(result.status).toBe('pass')
    expect(result.findings).toEqual([])
  }
})
test('独立副本和真实绑定均单列，伪造外层不能成为服务端绑定', () => {
  const data = input({ versionId, bundleEntryId: entryId, snapshot: legacy }, 'withdrawn')
  data.copies.push({ ...scope, id: 'bcp_01', entryId })
  data.counts.copies++
  const result = inventoryCyTemplates(data)
  expect(result.status).toBe('pass')
  expect(result.counts).toMatchObject({ bound: 1, protectedCopies: 1 })
  expect(
    inventoryCyTemplates(input({ versionId: 'wrong', bundleEntryId: entryId, snapshot: legacy })).counts
      .bound,
  ).toBe(0)
})
test('完整旧形状无证据、多解、内容或时间不一致只交人工核查', () => {
  const missing = input()
  missing.batches = []
  missing.entries = []
  missing.counts.entries = 0
  missing.counts.batches = 0
  const multi = input()
  multi.entries.push({ ...entry(), id: 'bnd_78b880b6-216e-49bd-9710-c51b22166178' })
  multi.counts.entries++
  const mismatch = input()
  mismatch.entries[0]!.payload.note = 'different'
  const late = input(legacy, 'withdrawn')
  late.versions[0]!.createdAt = '2026-02-02T00:00:00.000Z'
  for (const [data, reason] of [
    [missing, 'missing_history'],
    [multi, 'ambiguous_history'],
    [mismatch, 'evidence_mismatch'],
    [late, 'outside_window'],
  ] as const) {
    const report = inventoryCyTemplates(data)
    expect(report.status).toBe('blocked')
    expect(report.findings).toMatchObject([{ classification: reason }])
  }
})
test('跨域、缺链、损坏摘要、截断输入不可放行', () => {
  const base = input()
  for (const change of [
    { complete: false },
    { versions: [] },
    { counts: undefined },
    { templates: [{ ...base.templates[0], ownerNamespace: 'other' }] },
    { versions: [{ ...base.versions[0], snapshotHash: '0'.repeat(64) }] },
    { entries: [{ ...entry(), ownerUserId: 'personal' }] },
    { batches: [{ ...bundle(), source: 'ic' }] },
    { versions: [{ ...base.versions[0], templateId: 'other' }] },
  ]) {
    expect(inventoryCyTemplates({ ...base, ...change }).status).toBe('invalid')
  }
})
test('CLI 只读标准输入，正常和畸形报告均不泄露原值', () => {
  const data = input()
  const raw = JSON.stringify(data)
  const result = cli(raw)
  expect(result.status).toBe(1)
  expect(JSON.parse(result.stdout)).toEqual(inventoryCyTemplates(data))
  const secret = 'postgres://private:token@localhost/private-path'
  for (const invalid of [cli(secret), cli(raw, [secret]), cli('{}')]) {
    expect(invalid.status).toBe(2)
    expect(invalid.stderr).toBe('')
    expect(invalid.stdout).not.toContain('private')
  }
  expect(result.stderr).toBe('')
  for (const value of [entryId, label, 'private', templateId, versionId, data.versions[0]!.snapshotHash])
    expect(result.stdout).not.toContain(value)
})

test('同键新批次不能覆盖旧证据，个人副本不能解锁旧版本', () => {
  const data = input(legacy, 'superseded')
  const newId = 'bnd_78b880b6-216e-49bd-9710-c51b22166178'
  data.entries.unshift({ ...entry(), id: newId, batchId: data.batches[1]!.id })
  data.counts.entries++
  data.copies.push({ ...scope, id: 'bcp_local', entryId })
  data.counts.copies++
  const report = inventoryCyTemplates(data)
  expect(report.status).toBe('blocked')
  expect(report.counts.protectedCopies).toBe(1)
  expect(report.findings).toMatchObject([{ classification: 'legacy_candidate', batchStatus: 'superseded' }])
  expect(
    inventoryCyTemplates({ ...data, copies: [{ ...data.copies[0], workspaceId: 'other' }] }).status,
  ).toBe('invalid')
})
test('服务端绑定缺失原件和内容完全相同的自建仅提示人工核对', () => {
  const bound = input({ versionId, bundleEntryId: entryId, snapshot: legacy })
  bound.entries = []
  bound.counts.entries = 0
  expect(inventoryCyTemplates(bound).findings).toMatchObject([{ classification: 'missing_binding_target' }])
  const first = input(legacy)
  const other = { workspaceId: 'second-space', ownerNamespace: 'second-namespace', workbench: 'cy' }
  const second = { ...first, scope: other, templates: [{ ...first.templates[0], ...other }] }
  const a = inventoryCyTemplates(first)
  const b = inventoryCyTemplates(second)
  expect(a.findings[0]?.ref).not.toEqual(b.findings[0]?.ref)
  for (const report of [a, b]) {
    expect(report).toMatchObject({
      status: 'blocked',
      reason: 'manual_review_required',
      counts: { bound: 0 },
      findings: [{ classification: 'legacy_candidate' }],
    })
  }
})
