import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

type Target = {
  host: string
  databases: string[]
  commit: string
  releaseId: string
  rollback: string
  config: string
  migrations: string
  resources: string
  profiles: string
  credentialRefs: string
  cosPrefix: string
  origin: string
}
type Plan = { maxEvidenceAgeMinutes?: number; business: Target; platform: Target; environment: string }
type Proof = Plan & {
  phase: string
  observedAt: string
  checks: Record<string, boolean>
  components: Record<string, string>
}
const businessParts = ['database', 'api', 'web']
const platformParts = ['platform-api', 'platform-media-worker']

function checkTarget(plan: Target, actual: Target) {
  assert.match(plan.host, /^[a-z0-9][a-z0-9.-]*[a-z0-9]$/)
  assert(Array.isArray(plan.databases) && plan.databases.length > 0)
  for (const db of plan.databases) assert.match(db, /^[a-z0-9.-]+:[1-9]\d{0,4}\/[\w-]+$/)
  assert.match(plan.commit, /^[a-f0-9]{40}$/)
  for (const id of [plan.releaseId, plan.rollback]) assert.match(id, /^[\w-][\w.-]*$/)
  assert.notEqual(plan.releaseId, plan.rollback)
  assert.match(plan.cosPrefix, /^(?:[\w-]+\/)+$/)
  assert.match(plan.origin, /^https:\/\/[a-z0-9.-]+(:\d+)?$/)
  assert.equal(new URL(plan.origin).origin, plan.origin)
  for (const key of ['config', 'migrations', 'resources', 'profiles', 'credentialRefs'] as const) {
    assert.match(plan[key], /^[a-f0-9]{64}$/, key)
  }
  for (const key of Object.keys(plan) as (keyof Target)[]) {
    assert.deepEqual(actual[key], plan[key], key)
  }
}
function checkFreshness(observedAt: string, minutes = 30) {
  const age = Date.now() - Date.parse(observedAt)
  assert(
    Number.isSafeInteger(minutes * 60_000) && Number.isInteger(minutes) && minutes > 0,
    '批准单证据窗口须为正整数分钟',
  )
  assert(age >= 0 && age <= minutes * 60_000, '证据过期或时间错误')
}

export function checkRelease(phase: string, plan: Plan, proof: Proof) {
  assert(['before', 'after'].includes(phase) && proof.phase === phase, '阶段不符')
  assert(
    ['test', 'production'].includes(plan.environment) && proof.environment === plan.environment,
    '环境不符',
  )
  checkFreshness(proof.observedAt, plan.maxEvidenceAgeMinutes)
  checkTarget(plan.business, proof.business)
  checkTarget(plan.platform, proof.platform)
  assert.notEqual(plan.business.host, plan.platform.host, '主机冲突')
  assert(!plan.business.databases.some((db) => plan.platform.databases.includes(db)), '数据库冲突')
  for (const part of businessParts) assert.equal(proof.components[part], plan.business.releaseId, part)
  for (const part of platformParts) assert.equal(proof.components[part], plan.platform.releaseId, part)
  const required =
    phase === 'before'
      ? ['restore', 'switch', 'rollback', 'regression']
      : ['health', 'readOnly', 'ic', 'cy', 'jm', 'modelCatalog', 'assetRead']
  for (const check of ['cors', 'permissions', 'data', ...required])
    assert.equal(proof.checks[check], true, check)
}

function read<T>(file: string): T {
  const data: unknown = JSON.parse(readFileSync(file, 'utf8'))
  assert(data && typeof data === 'object' && !Array.isArray(data))
  return data as T
}
function checkSnapshot(root: string, target: Target) {
  const manifest = read<{ head: string; dirty: boolean; releaseId: string; artifacts: string[] }>(
    join(root, 'manifest.json'),
  )
  assert.equal(manifest.head, target.commit, '业务提交号')
  assert.equal(manifest.dirty, false, '业务工作树')
  assert.equal(manifest.releaseId, target.releaseId, '业务版本')
  assert.deepEqual(manifest.artifacts.sort(), [...businessParts].sort())
  for (const part of businessParts)
    assert.equal(
      read<{ releaseId: string }>(join(root, part, 'release.json')).releaseId,
      target.releaseId,
      part,
    )
}

if (import.meta.main) {
  const [phase, approved, observed, snapshot, ...extra] = process.argv.slice(2)
  assert(
    phase && approved && observed && !extra.length && Boolean(snapshot) === (phase === 'before'),
    'before 批准单 实测单 业务快照目录 或 after 批准单 实测单',
  )
  const plan: Plan = read(approved)
  checkRelease(phase, plan, read(observed))
  if (snapshot) checkSnapshot(snapshot, plan.business)
  console.log('PASS', phase, plan.business.releaseId, plan.platform.releaseId)
}
