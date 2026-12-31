import { selftest } from '../migration/selftest.mts'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { verified } from '../migration/validated.mts'

async function launch(name: string, timeout = 120000) {
  const child = spawn(process.execPath, ['--run', name], { stdio: 'inherit', timeout })
  const [status, signal] = await once(child, 'close')
  assert.equal(status, 0, name + ' 失败 ' + String(signal ?? status))
}
async function group(tasks: Promise<unknown>[]) {
  const results = await Promise.allSettled(tasks)
  for (const result of results) if (result.status === 'rejected') throw result.reason
}
const scripts = (...names: string[]) => names.map(launch)
const test = () => group(scripts('test:contract', 'test:media', 'test:python', 'test:registry'))
const strict = () => group(scripts('python:types', 'python:deps'))
async function verify() {
  await launch('python:sync')
  const prepared = group([
    ...scripts('doctor', 'knip', 'public:check'),
    strict(),
    import('./quality.mts').then((m) => m.workspace()),
  ])
  await group([selftest(), prepared])
  assert(verified() && !process.exitCode, '工作区检查未通过')
  await launch('build:business')
  await group([
    test(),
    launch('contract:breaking'),
    import('./architecture.mts'),
    import('../migration/run.mts').then((m) => m.runMigration({ command: 'verify', id: undefined })),
  ])
  assert(verified() && !process.exitCode, '验证未通过')
  await launch('api:types', 180000)
  await launch('api:guard', 420000)
  await launch('api:docs', 300000)
}
const command = process.argv[2]
if (command === 'verify') await verify()
else if (command === 'test') await test()
else if (command === 'strict') await strict()
else throw new Error('未知检查组')
