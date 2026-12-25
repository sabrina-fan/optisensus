import { coverage } from './verify-map.mts'
import { plan, help, codes } from './verify-plan.mts'
import { history, record, replay, verify } from './verify-run.mts'

const args = process.argv.slice(2)
const json = args.includes('--json')
const verbose = args.includes('--verbose')
const print = (data: unknown) => console.log(JSON.stringify(data, null, json ? 0 : 2))
function inspect(name: string, value: string) {
  if (name === 'list') return print(help)
  if (name === 'evidence') return print(value ? { record: record(value) } : { runs: history() })
  const report = coverage(value)
  if (name === 'drift') {
    const status = report.fresh ? 'passed' : 'stale'
    process.exitCode = codes[status]
    return print({
      status,
      baseline: report.baseline,
      changed: report.changed,
      review: report.review,
      next: report.fresh ? '' : 'pnpm verify full',
    })
  }
  return showMap(report)
}
function showMap(report: ReturnType<typeof coverage>) {
  if (json) return print(report)
  console.log(
    '证据',
    report.baseline,
    report.fresh ? '有效' : '缺失或过期',
    '样例匹配',
    report.matched,
    '/',
    report.total,
  )
  for (const row of report.features)
    console.log(row.id, row.name, row.state, '样例', row.samples, row.target ? '已接入' : '未接入')
}
type HumanSummary = {
  exit: number
  status: string
  ms: number
  dir: string
  diagnostic: string
}
function printRunResult(summary: HumanSummary, log: string, verbose: boolean) {
  if (verbose) {
    console.log(log.trimEnd())
  } else if (summary.exit !== 0) {
    const diagnostic = summary.diagnostic || log.trimEnd().slice(-1800)
    if (diagnostic) console.log(diagnostic)
  }
  console.log(summary.status, summary.ms + ' ms', summary.dir + '/summary.json')
  console.log('完整日志', summary.dir + '/run.log')
}
function enableVerboseReporters(verbose: boolean, json: boolean) {
  if (!verbose || json) return
  process.env.OPTISENSUS_TEST_REPORTER = 'spec'
  process.env.ARCH_VERBOSE = '1'
}
async function main() {
  const query = plan(args)
  const repeat = query.name === 'replay' ? replay(query.value) : undefined
  const p = repeat?.p ?? query
  if (args.includes('--dry-run')) return print({ ...p, status: 'planned' })
  if (!p.argv.length) return inspect(p.name, p.value)
  enableVerboseReporters(verbose, json)
  const { summary, log } = await verify(p, repeat?.prior)
  process.exitCode = summary.exit
  if (json) return print(summary)
  printRunResult(summary, log, verbose)
  if (summary.blocked.length)
    console.log('未通过', summary.blocked.map((b) => b.id + ' ' + b.state).join(', '))
  if (summary.exit) console.error(summary.next, summary.reproduce)
}
try {
  await main()
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  const usage = error instanceof Error && (error.name === 'AssertionError' || /运行记录|原命令/.test(message))
  const status = message.startsWith('检查占用') ? 'busy' : usage ? 'usage' : 'environment'
  process.exitCode = codes[status]
  print({ status, message, exit: process.exitCode })
}
