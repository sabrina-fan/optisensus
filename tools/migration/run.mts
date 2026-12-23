import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  base,
  catalog,
  checkCompiler,
  checkTask,
  gate,
  inventory,
  output,
  probes,
  run,
  targetPath,
  validate,
  type Suites,
} from './contracts.mts'
import { render } from './report.mts'
import { checkImports, referenceGraph } from './inventory.mts'

function save(name: string, data: unknown) {
  writeFileSync(`${output}/${name}.json`, JSON.stringify(data, null, 2) + '\n')
}

function checkDependencies() {
  const files = run('git', [
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude-standard',
    '--',
    '.',
    ':!references',
  ])
    .split('\0')
    .filter((p) => /\.[mc]?[jt]sx?$/.test(p) && existsSync(p))
  checkImports(files, `${output}/dependencies.json`)
  console.log(`依赖边界检查通过，扫描 ${files.length} 个自有 JS / TS 文件。`)
}

async function main() {
  const [, , command, id, ...other] = process.argv
  assert(command === 'plan' || command === 'verify' || command === 'gate')
  assert(!other.length && !(id && command === 'verify'), '仅 plan 和 gate 支持指定一个编号')
  mkdirSync(output, { recursive: true })
  const verify = command !== 'plan'
  const artifacts = ['plan.json', 'dependencies.json', 'references.json']
  if (verify) artifacts.push('index.html', 'results.json', 'report.png', 'player.png')
  for (const file of artifacts) rmSync(`${output}/${file}`, { force: true })

  console.log(run('python3', ['docs/check.py']).trim())
  const snapshot = inventory()
  const tasks = catalog()
  const suites: Suites = JSON.parse(readFileSync(`${base}/cases.json`, 'utf8'))
  validate(tasks, suites)
  if (id)
    assert(
      tasks.some((t) => t.id === id),
      `无此编号 ${id}`,
    )
  // 自测写独立临时目录，依赖图检查只读源码。两项都通过后才能开始回放。
  const [tests, { graph, importers }] = await Promise.all([
    verify
      ? promisify(execFile)(
          process.execPath,
          ['--test', '--test-timeout=20000', `${base}/contracts.test.mts`],
          {
            timeout: 60000,
            killSignal: 'SIGKILL',
            maxBuffer: 16 * 1024 * 1024,
          },
        )
      : undefined,
    Promise.resolve().then(() => {
      checkDependencies()
      return referenceGraph()
    }),
  ])
  if (tests) console.log(tests.stdout.trim())
  save('references', graph)
  const plan = tasks.map((task) => ({
    ...task,
    samples: suites[task.id] ?? [],
    baseline: probes[task.id]?.path,
    adapter: targetPath(task.id),
    importers: importers[task.id],
    next: task.pending
      ? '等待负责人确认'
      : !suites[task.id]
        ? '补充验收样例'
        : existsSync(targetPath(task.id))
          ? '运行新旧对照'
          : '等待新版接入',
  }))
  save('plan', { snapshot, plan })
  if (!verify) {
    if (id)
      console.log(
        JSON.stringify(
          plan.find((t) => t.id === id),
          null,
          2,
        ),
      )
    console.log(`${plan.length} 项迁移清单已写入 ${output}/plan.json`)
    return
  }

  console.log(`已核对本地 TypeScript ${checkCompiler()}。`)
  console.log(
    run(
      'tsc',
      [
        '--noEmit',
        '-p',
        'tsconfig.json',
        '--incremental',
        '--tsBuildInfoFile',
        '.cache/typecheck.tsbuildinfo',
      ],
      '',
      60000,
    ).trim() || '类型检查通过。',
  )
  const rows = tasks.map((t) => checkTask(t, suites[t.id]))
  const time = new Date().toISOString()
  save('results', { time, snapshot, rows })
  writeFileSync(`${output}/index.html`, render(rows, snapshot, time, suites))
  console.log(pathToFileURL(resolve(output, 'index.html')).href)
  const failures = rows.filter((r) => ['failed', 'drift'].includes(r.state))
  assert(!failures.length, `${failures.map((t) => t.id).join(' ')} 存在差异，详见 ${output}/results.json`)
  console.log(run('playwright', ['test', '-c', `${base}/playwright.config.mts`], '', 70000).trim())
  inventory()
  const count = rows.reduce((n, r) => n + (r.source ? r.count : 0), 0)
  console.log(
    `原版 ${count} 条样例回放通过。新版样例一致 ${rows.filter((r) => r.state === 'matched').length}/${rows.length} 项，待定 ${rows.filter((r) => r.pending).length} 项。`,
  )
  if (command === 'gate') gate(rows, id)
}

try {
  await main()
} catch (error) {
  if (error && typeof error === 'object' && 'stdout' in error && error.stdout) console.error(error.stdout)
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
