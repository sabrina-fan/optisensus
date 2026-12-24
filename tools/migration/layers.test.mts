import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { checkImports } from './inventory.mts'
import { scratch } from './scratch.mts'
test('架构规则隔离领域、浏览器、工作台、中台和模块私有实现', async (t) => {
  const root = dirname(scratch(t))
  const report = join(root, 'policy.json')
  const entry = (name: string, dependency?: string) => {
    const file = join(root, name + '.mts')
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, dependency ? `import '${dependency}'` : 'export {}')
    return file
  }
  const module = 'modules/cy-studio/book'
  const denied = [
    entry(module + '/api/domain/task', 'react'),
    entry(module + '/api/application/job', '../infrastructure/db.mts'),
    entry(module + '/api/infrastructure/db', '@prisma/client'),
    entry('apps/web/ui', '../../bridge.mts'),
    entry('bridge', 'node:fs'),
    entry('engines/video/input', '../../modules/cy-studio/book/api/index.mts'),
    entry('packages/shared/input', '../../modules/cy-studio/book/api/index.mts'),
    entry('apps/api/worker', 'openai'),
    entry('platform/auth/input', '../../helper.mts'),
    entry('bridge-private', './modules/cy-studio/book/api/domain/task.mts'),
    entry(module + '/web/page', '../../../../helper.mts'),
    entry('helper', './modules/jimeng/foo/web/index.mts'),
    entry('modules/jimeng/foo/web/index'),
    entry('apps/api/handler', '../../modules/cy-studio/book/api/domain/task.mts'),
    entry(module + '/api/index'),
  ]
  await assert.rejects(checkImports(denied, report), /依赖边界违规/)
  const violations = JSON.parse(readFileSync(report, 'utf8')).summary.violations as {
    rule: { name: string }
    from: string
  }[]
  assert(violations.some((v) => v.from.endsWith('bridge-private.mts') && v.rule.name === 'public-entry'))
  for (const rule of [
    'domain-pure',
    'application-independent',
    'web-safe',
    'engines-independent',
    'packages-independent',
    'model-gateway',
    'shared-indirect',
    'workbench-indirect',
    'public-entry',
  ]) {
    assert(
      violations.some((v) => v.rule.name === rule),
      rule,
    )
  }
  await checkImports(
    [
      entry(module + '/api/domain/task'),
      entry(module + '/api/application/job', '../domain/task.mts'),
      entry(module + '/api/index', './application/job.mts'),
      entry('apps/api/handler', '../../modules/cy-studio/book/api/index.mts'),
      entry('apps/web/ui', 'react'),
    ],
    report,
  )
})

test('阻断模块成环、拼错工作台、反向引用应用、无法解析的依赖', async (t) => {
  const root = dirname(scratch(t))
  const report = join(root, 'boundary.json')
  function file(path: string, source = 'export {}') {
    const name = join(root, path + '.mts')
    mkdirSync(dirname(name), { recursive: true })
    writeFileSync(name, source)
    return name
  }
  const book = 'modules/cy-studio/book/api/'
  const video = 'modules/cy-studio/video/api/'
  const files = [
    file(book + 'index'),
    file(video + 'index'),
    file(book + 'page', "import '../../video/api/index.mts'"),
    file(video + 'view', "import '../../book/api/index.mts'"),
    file('modules/typo/job/api/index'),
    file('apps/api/main'),
    file('packages/core/use', "import '../../apps/api/main.mts'"),
    file('platform/log/from-helper', "import '../../helper.mts'"),
    file('helper', "import './apps/api/main.mts'"),
    file('apps/web/view', "import './missing.mts'"),
  ]
  await assert.rejects(checkImports(files, report), /依赖边界违规/)
  const errors = JSON.parse(readFileSync(report, 'utf8')).summary.violations as {
    from: string
    rule: { name: string }
  }[]
  for (const [index, rule] of [
    [2, 'module-cycle'],
    [3, 'module-cycle'],
    [4, 'unknown-workbench'],
    [6, 'no-app-import'],
    [7, 'no-app-import'],
    [9, 'unresolved-import'],
  ] as const) {
    assert(
      errors.some((e) => e.from === files[index] && e.rule.name === rule),
      rule,
    )
  }
  await checkImports(
    [file(book + 'index'), file(video + 'index'), file(book + 'page', "import '../../video/api/index.mts'")],
    report,
    ['cy-studio/book -> cy-studio/video'],
  )
})
