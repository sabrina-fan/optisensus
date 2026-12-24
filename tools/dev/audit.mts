import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'

const pnpm = process.env.npm_execpath
assert(pnpm, '请使用 pnpm audit:all')

function findings(name: string, stdout: string) {
  const report = JSON.parse(stdout)
  const issues: string[] = []
  if (name === 'pnpm') {
    assert(report.metadata?.vulnerabilities && report.advisories)
    for (const key of Object.keys(report.advisories)) {
      const advisory = report.advisories[key]
      for (const finding of advisory.findings) {
        issues.push(`${advisory.module_name}@${finding.version} ${advisory.severity} ${advisory.url}`)
      }
    }
  } else {
    assert(Array.isArray(report.dependencies) && report.dependencies.length)
    for (const dep of report.dependencies) {
      for (const vuln of dep.vulns) issues.push(`${dep.name}@${dep.version} ${vuln.id}`)
    }
  }
  return issues
}

function audit(name: string, command: string, args: string[]) {
  // 两个 CLI 发现漏洞时也返回非零，先读取报告，再判断扫描是否完整。
  execFile(
    command,
    args,
    { encoding: 'utf8', timeout: 180000, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024 },
    (error, stdout, stderr) => {
      try {
        const issues = findings(name, stdout)
        if (issues.length) {
          console.error(name, '发现已知漏洞', ...issues)
          process.exitCode = 1
          return
        }
        assert.ifError(error)
        console.log(name, '未发现已知漏洞')
      } catch {
        console.error(name, '审计未完成，请检查网络、工具及依赖环境', error?.message ?? stderr)
        process.exitCode = 1
      }
    },
  )
}

audit('pnpm', process.execPath, [pnpm, 'audit', '--json', '--fetch-retries=1'])
audit('pip-audit', 'uv', [
  'run',
  '--locked',
  '--isolated',
  'pip-audit',
  '--local',
  '--strict',
  '--format=json',
  '--progress-spinner',
  'off',
  '--timeout',
  '15',
])
