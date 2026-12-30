import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { checkRelease } from './release-evidence.mts'

function fixture(phase = 'before') {
  const target = (name: string, digit: string) => ({
    host: name + '.test',
    databases: [name + '.test:5432/' + name],
    commit: digit.repeat(40),
    releaseId: name + '-v2',
    config: digit.repeat(64),
    migrations: digit.repeat(64),
    resources: digit.repeat(64),
    profiles: digit.repeat(64),
    credentialRefs: digit.repeat(64),
    cosPrefix: 'recordings/' + name + '/',
    origin: 'https://web.test',
    rollback: name + '-v1',
  })
  const plan = { environment: 'test', business: target('business', '1'), platform: target('platform', '2') }
  const proof = {
    ...structuredClone(plan),
    phase,
    observedAt: new Date().toISOString(),
    checks: {
      cors: true,
      permissions: true,
      data: true,
      restore: true,
      switch: true,
      rollback: true,
      regression: true,
      health: true,
      readOnly: true,
      ic: true,
      cy: true,
      jm: true,
      modelCatalog: true,
      assetRead: true,
    },
    components: {
      database: 'business-v2',
      api: 'business-v2',
      web: 'business-v2',
      'platform-api': 'platform-v2',
      'platform-media-worker': 'platform-v2',
    },
  }
  return { plan, proof }
}

test('拒绝错机、错库、缺文件、版本漂移和缺回退，健康通过仍需核心业务证据', () => {
  for (const phase of ['before', 'after']) {
    const { plan, proof } = fixture(phase)
    checkRelease(phase, plan, proof)
    for (const key of Object.keys(proof.platform)) {
      expect(() =>
        checkRelease(phase, plan, { ...proof, platform: { ...proof.platform, [key]: undefined } }),
      ).toThrow(key)
    }
    for (const checks of [
      { cors: false },
      { permissions: false },
      phase === 'before' ? { rollback: false } : { jm: false },
    ]) {
      expect(() => checkRelease(phase, plan, { ...proof, checks: { ...proof.checks, ...checks } })).toThrow(
        Object.keys(checks)[0]!,
      )
    }
    expect(() =>
      checkRelease(phase, plan, { ...proof, components: { ...proof.components, api: 'business-v1' } }),
    ).toThrow('api')
    expect(() => checkRelease(phase, plan, { ...proof, observedAt: '2000-01-01T00:00:00Z' })).toThrow('过期')
  }
})

test('批准单本身也要隔离主机与数据库，拒绝通配来源与生产测试混用', () => {
  const { plan, proof } = fixture()
  for (const override of [
    { host: plan.business.host },
    { databases: plan.business.databases },
    { origin: '*' },
    { cosPrefix: '../' },
    { rollback: plan.platform.releaseId },
  ]) {
    const platform = { ...plan.platform, ...override }
    expect(() => checkRelease('before', { ...plan, platform }, { ...proof, platform })).toThrow(
      /主机冲突|数据库冲突|match|unequal|Expected/,
    )
  }
  expect(() => checkRelease('before', plan, { ...proof, environment: 'production' })).toThrow('环境不符')
})

test('发布入口读取三份实际标记，拒绝混装和脏快照', ({ onTestFinished }) => {
  const dir = mkdtempSync(join(tmpdir(), 'quality-release-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const { plan, proof } = fixture()
  const write = (name: string, value: unknown) => writeFileSync(join(dir, name), JSON.stringify(value))
  write('approved', plan)
  write('observed', proof)
  const { commit: head, releaseId } = plan.business
  const artifacts = ['database', 'api', 'web']
  const manifest = { head, releaseId, dirty: false, artifacts }
  write('manifest.json', manifest)
  for (const part of artifacts) {
    mkdirSync(join(dir, part))
    write(part + '/release.json', { releaseId })
  }
  const check = () =>
    execFileSync(
      process.execPath,
      ['tools/dev/release-evidence.mts', 'before', join(dir, 'approved'), join(dir, 'observed'), dir],
      { encoding: 'utf8', stdio: 'pipe', timeout: 5000 },
    )
  expect(check()).toContain('PASS before')
  write('manifest.json', { ...manifest, dirty: true })
  expect(check).toThrow('业务工作树')
  write('manifest.json', manifest)
  write('web/release.json', { releaseId: 'old' })
  expect(check).toThrow('web')
})

test('只允许批准单调整证据窗口，过期、未来和非法时长仍拒绝', () => {
  const { plan, proof } = fixture()
  const observed = {
    ...proof,
    observedAt: new Date(Date.now() - 45 * 60_000).toISOString(),
    maxEvidenceAgeMinutes: 60,
  }
  expect(() => checkRelease('before', plan, observed)).toThrow('过期')
  const approved = { ...plan, maxEvidenceAgeMinutes: 60 }
  checkRelease('before', approved, observed)
  expect(() =>
    checkRelease('before', approved, {
      ...observed,
      observedAt: new Date(Date.now() + 60_000).toISOString(),
    }),
  ).toThrow('过期')
  for (const maxEvidenceAgeMinutes of [0, -1, 1.5, Infinity])
    expect(() => checkRelease('before', { ...approved, maxEvidenceAgeMinutes }, proof)).toThrow('窗口')
})
