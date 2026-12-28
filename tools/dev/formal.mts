import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { samplingEvents } from './formal-sampling.mts'
import type { gate } from '../migration/contracts.mts'

const read = (path: string) => readFileSync(path, 'utf8')
const out = resolve('.cache/formal/report')
const scratch = mkdtempSync(join(tmpdir(), 'optisensus-formal-'))
const skill = join(
  process.env.PSTACK_SKILLS_DIR ?? join(homedir(), '.local/share/pstack/skills'),
  'statechart/scripts/statechart.ts',
)
const jar = process.env.TLA2TOOLS ?? join(homedir(), '.local/share/pstack-toolchains/tla2tools-1.7.4.jar')
const env: NodeJS.ProcessEnv = { ...process.env, TLA2TOOLS: jar }
delete env.STATECHART_LEAN_REPLAY
delete env.STATECHART_LEAN_EXTRACT_CMD

function command(file: string, args: string[], code = 0) {
  const r = spawnSync(file, args, {
    cwd: scratch,
    env,
    encoding: 'utf8',
    timeout: 120000,
    killSignal: 'SIGKILL',
    maxBuffer: 16 * 1024 * 1024,
  })
  if (r.error) throw r.error
  assert.equal(r.status, code, [file, r.stderr, r.stdout].join('\n').slice(-1800))
  return r.stdout.trim()
}
async function draw(path: string) {
  const { render } = await import('mermaid')
  const { svg } = await render(path.replace('/', '-'), read(join(scratch, path + '.mmd')))
  assert(svg.startsWith('<svg'))
  writeFileSync(join(scratch, path + '.svg'), svg)
}
async function chart() {
  assert.equal(
    createHash('sha256').update(readFileSync(jar)).digest('hex'),
    '936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88',
  )
  env.JAVA ??= command('mise', ['which', 'java', '--tool', 'java@temurin-25'])
  const tlc = command(process.execPath, [skill, 'Frame.tla', '--view', 'frame-view.mjs', '--out', 'frame'])
  for (const rule of [
    'SingleOwner',
    'NoResubmit',
    'Conservation',
    'Consistent',
    'NoLateCharge',
    'NoNewGrant',
    'NoDeadlock',
    'Converges',
  ])
    assert(tlc.includes(rule), rule)
  console.log(tlc)
  const proof = command('lean', ['Gate.lean'])
  assert.match(proof, /gateSound.*axioms/)
  const lean = command(process.execPath, [skill, 'Gate.lean', 'gateSound', '--out', 'gate'])
  assert(lean.includes('Clean.'))
  console.log(proof)
  for (const path of ['frame/chart', 'gate/lemmas', 'gate/proof']) await draw(path)
  const z3 = resolve('.venv', process.platform === 'win32' ? 'Scripts/z3.exe' : 'bin/z3')
  const results = command(z3, ['-T:15', 'Quota.smt2'])
  assert.deepEqual(results.split(/\s+/), ['sat', 'unsat', 'sat'])
  const amounts = command(z3, ['-T:15', 'Cny.smt2'])
  assert.deepEqual(amounts.split(/\s+/), ['unsat', 'sat', 'sat', 'sat'])
  const cost = command(z3, ['-T:15', 'ModelCost.smt2'])
  assert.deepEqual(cost.split(/\s+/), ['unsat', 'sat', 'sat', 'sat'])
  writeFileSync(join(scratch, 'z3.txt'), [results, amounts, cost].join('\n'))
  console.log('Z3 逐单确认后只扣实付一次，待核保留预留，实扣零可释放')
  console.log('Z3 人民币合计可无损还原，缺币种不换算，零值和上界可达')
  console.log('Z3 正常模型可满足，结算不守恒无解，重复扣款反例可满足')
}
async function negative() {
  const file = join(scratch, 'Frame.tla')
  const source = read(file)
  writeFileSync(
    file,
    source.replace('remote = "none" /\\ retries = 0', 'remote \\in {"none","running"} /\\ retries = 0'),
  )
  command(process.execPath, [skill, 'Frame.tla', '--out', 'negative'], 1)
  const report = read(join(scratch, 'negative/report.md'))
  assert(
    report.includes('## NoResubmit breaks') &&
      /Send: .*calls=2/.test(report) &&
      !report.includes('Rules not checked'),
  )
  writeFileSync(file, source.replace("authorized /\\ ~revoked /\\ leaked'", "authorized /\\ leaked'"))
  command(process.execPath, [skill, 'Frame.tla', '--out', 'revocation'], 1)
  const race = read(join(scratch, 'revocation/report.md'))
  assert(race.includes('NoNewGrant breaks') && /Authorize:[\s\S]*Revoke:[\s\S]*Sign:/.test(race))
  cpSync('tools/migration/scenarios.mts', join(scratch, 'scenarios.mts'))
  const copy = join(scratch, 'broken.mts')
  const original = read('tools/migration/contracts.mts')
  writeFileSync(copy, original.replace("row.state !== 'matched'", "row.state === 'failed'"))
  const broken: typeof gate = (await import(pathToFileURL(copy).href)).gate
  const { catalog, gate: current } = await import('../migration/contracts.mts')
  const row = { ...catalog()[0]!, state: 'waiting', source: undefined, count: 1 }
  assert.throws(() => current([row]), /样例对照未通过/)
  assert.doesNotThrow(() => broken([row]))
  console.log('反例已复现，盲重提交会重复受理，错误门槛会放行等待中的样例')
}
const fingerprintInputs = [
  'tools/migration/contracts.mts',
  'tools/migration/scenarios.mts',
  'tools/migration/python-imports.py',
  'tools/migration/tests/test_import_properties.py',
  'contracts/mp-003/openapi.json',
  'contracts/mp-003-v2/openapi.json',
  'contracts/mp-003-v3/openapi.json',
  'contracts/mp-003-v3.1/openapi.json',
  'contracts/mp-003-v3.1/pin.json',
  'contracts/mp-003-v3.2/openapi.json',
  'contracts/mp-003-v3.2/pin.json',
  'contracts/mp-003-v3.2/sdk-lock.json',
  'apps/api/src/mp-003-client.ts',
  'apps/api/src/mp-003-contract-v3.ts',
  'apps/api/src/mp-003-validation-common.ts',
  'apps/api/src/mp-003-validation-v3.ts',
  'apps/api/src/mp-003-output-v3.ts',
  'apps/api/src/task-store-derive-input.ts',
  'apps/api/src/task-store-derive.ts',
  'apps/api/src/canvas-derive.ts',
  'apps/api/src/canvas-derive-source.ts',
  'apps/api/src/canvas-derive-task.ts',
  'apps/api/src/canvas-derive-job.ts',
  'apps/api/src/canvas-derive-execution.ts',
  'apps/api/src/canvas-derive-delivery.ts',
  'apps/api/src/canvas-derived-asset.ts',
  'apps/api/src/canvas-frame-request.ts',
  'apps/api/src/asset-preview-write-platform.ts',
  'contracts/mp-cost/openapi.json',
  'contracts/mp-cny/openapi.json',
  'apps/api/src/model-cost.ts',
  'apps/api/src/model-price-binding.ts',
  'apps/api/src/budget-reservation-refs.ts',
  'apps/api/src/model-gateway-budget.ts',
  'apps/api/src/budget-model-cost.ts',
  'apps/api/src/budgeted-call.service.ts',
  'apps/api/src/budget-lifecycle.ts',
  'apps/api/src/budget-scope.ts',
  'apps/api/src/budget-hypit.ts',
  'apps/api/src/asset-store-hypit-media.ts',
  'apps/api/src/hypit-execution-policy.ts',
  'apps/api/src/hypit-media-record.ts',
  'apps/api/src/hypit-media-transition.ts',
  'apps/api/src/asset-store-hypit-runs.ts',
  'apps/api/src/hypit-runs/policy.ts',
  'apps/api/src/hypit-runs/publisher.ts',
  'apps/api/src/hypit-runs/worker.ts',
  'apps/api/src/canvas-assistant/hypit-access.ts',
  'apps/api/src/canvas-assistant/hypit-jobs.ts',
  'apps/api/src/canvas-assistant/hypit-ledger.ts',
  'apps/api/src/canvas-assistant/hypit-output.ts',
  'apps/api/src/canvas-assistant/hypit-pages.ts',
  'apps/api/src/canvas-assistant/hypit-result.ts',
  'apps/api/src/canvas-assistant/hypit-run.ts',
  'infrastructure/database/prisma/business/migrations/20270101002000_ic_hypit_media_runs/migration.sql',
  'tools/dev/formal-sampling.mts',
  'tools/dev/execution.machine.mts',
  'tools/dev/formal.test.mts',
  'tools/dev/formal.mts',
  ...[
    'Frame.cfg',
    'Frame.tla',
    'Gate.lean',
    'Quota.smt2',
    'Cny.smt2',
    'ModelCost.smt2',
    'frame-view.mjs',
  ].map((name) => 'tools/formal/' + name),
]
function fingerprint() {
  return Object.fromEntries(
    fingerprintInputs.map((path) => [path, createHash('sha256').update(readFileSync(path)).digest('hex')]),
  )
}
try {
  mkdirSync(out, { recursive: true })
  rmSync(join(out, 'passed.json'), { force: true })
  assert(existsSync(skill), '需要本机 pstack statechart')
  const inputs = fingerprint()
  execFileSync(process.execPath, ['--run', 'test:properties'], { timeout: 90000, stdio: 'inherit' })
  cpSync('tools/formal', scratch, { recursive: true })
  await chart()
  await negative()
  for (const name of ['frame', 'gate', 'negative', 'revocation', 'z3.txt'])
    cpSync(join(scratch, name), join(out, name), { recursive: true })
  assert.deepEqual(fingerprint(), inputs, '验证期间输入发生变化')
  const report = { at: new Date().toISOString(), inputs, samplingEvents }
  writeFileSync(join(out, 'passed.json'), JSON.stringify(report, null, 2))
  console.log(out)
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
