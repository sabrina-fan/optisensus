import assert from 'node:assert/strict'
import { accessSync, constants, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'
import { checkPreviewTools } from './preview-tools.mts'
import { verifyCompilerVersion, runAsync } from '../migration/contracts.mts'

const full = process.argv.includes('--full')
const report = process.argv.includes('--report')
const jobs: Promise<{ name: string; detail: string; ok: boolean }>[] = []
function check(name: string, probe: () => string | Promise<string>) {
  jobs.push(
    Promise.resolve()
      .then(probe)
      .then((detail) => ({ name, detail, ok: true }))
      .catch((error: unknown) => {
        console.error(name, error instanceof Error ? error.message : error)
        process.exitCode = 1
        return { name, detail: '未通过，详见终端', ok: false }
      }),
  )
}
const cli = async (name: string, ...args: string[]) => (await runAsync(name, args, 10000)).trim()
const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
check('Node.js', () => {
  const expected = readFileSync('.node-version', 'utf8').trim()
  assert.equal(manifest.engines.node, expected)
  assert.equal(process.versions.node, expected)
  return process.versions.node
})
check('pnpm', async () => {
  const version = await cli('pnpm', '--version')
  assert.equal('pnpm@' + version, manifest.packageManager)
  return version
})
check('TypeScript', async () => verifyCompilerVersion(await cli('tsc', '--version')))
check('开发依赖', () => {
  for (const [name, version] of Object.entries(manifest.devDependencies)) {
    const actual = JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8')).version
    if (typeof version === 'string' && /^\d/.test(version)) assert.equal(actual, version, name)
  }
  return 'Oxlint · Oxfmt · Knip · Pyright · Vitest · Turbo'
})
check('离线原型开发依赖', () => {
  checkPreviewTools()
  return 'Playwright · axe · TypeScript'
})
check('Python 工具环境', async () => {
  const python = resolve('.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
  return (await Promise.all([cli('uv', '--version'), cli(python, '--version')])).join(' · ')
})
check('Python 系统脚本', async () => {
  const version = await cli('python3', '--version')
  assert.match(version, /^Python 3\./)
  return version
})
check('FFmpeg / FFprobe', async () => {
  const [encoders, scale, ffmpeg, ffprobe] = await Promise.all([
    cli('ffmpeg', '-hide_banner', '-encoders'),
    cli('ffmpeg', '-hide_banner', '-h', 'filter=scale'),
    cli('ffmpeg', '-version'),
    cli('ffprobe', '-version'),
  ])
  for (const encoder of ['libx264', 'libvpx', 'aac']) assert(encoders.includes(' ' + encoder + ' '), encoder)
  assert(scale.includes('reset_sar'), '缺少 scale reset_sar')
  return ffmpeg.split(' ')[2] + ' / ' + ffprobe.split(' ')[2]
})
if (full) {
  check('Git 提交钩子', async () => {
    const path = await cli('git', 'config', '--get', 'core.hooksPath')
    assert.equal(path, '.githooks')
    accessSync(path + '/pre-commit', constants.X_OK)
    return path + '/pre-commit'
  })
  check(
    '两仓接口契约',
    async () => (await cli(process.execPath, 'tools/dev/compare.mts')).split('，SHA-256')[0]!,
  )
  check('Docker / Compose', async () => {
    const context = process.platform === 'darwin' ? 'colima-optisensus' : 'default'
    const versions = await Promise.all([
      cli('docker', '--context', context, 'version', '--format', '{{.Server.Version}}'),
      cli('docker', 'compose', 'version', '--short'),
    ])
    return versions.join(' / ') + ' · ' + context
  })
  check('Tailscale', async () => {
    const [status, version] = await Promise.all([
      cli('tailscale', 'status', '--json'),
      cli('tailscale', 'version'),
    ])
    assert.equal(JSON.parse(status).BackendState, 'Running')
    return version.split('\n')[0]! + ' · 服务运行中'
  })
}

const launch = chromium.launch({ timeout: 15000 }).catch((error: unknown) => ({ error }))
const results = await Promise.all(jobs)
try {
  const browser = await launch
  if ('error' in browser) throw browser.error
  try {
    results.push({ name: 'Chromium', detail: browser.version(), ok: true })
    if (report) {
      const output = '.cache/doctor'
      mkdirSync(output, { recursive: true })
      const page = await browser.newPage({ offline: true, viewport: { width: 940, height: 580 } })
      const passed = results.filter((r) => r.ok).length
      const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
      const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Optisensus 开发环境</title>
<style>
body{background:#f2f6fa;color:#192f49;margin:0;font:16px/1.5 system-ui,sans-serif}
main{max-width:860px;margin:auto;padding:30px 0}header,li{display:flex;align-items:center;gap:24px}
header{justify-content:space-between}h1{font-size:28px;margin:6px 0 0}small{color:#48678d;letter-spacing:1px}
strong{font-size:28px}ul{background:white;padding:0 24px;border:1px solid #dbe3ee;border-radius:12px;list-style:none}
li{padding:11px 0}li+li{border-top:1px solid #e9edf2}b{width:170px}span{flex:1;color:#516378}
em{font-style:normal;background:#e5f6f0;padding:2px 10px;border-radius:6px;color:#087454;font-size:14px}
.fail{background:#ffe9e2;color:#ae3720}
</style><main><header><div><small>OPTISENSUS　/　${full ? '本机与联调环境' : '工程环境'}</small>
<h1>开发环境自检</h1></div><strong>${passed} / ${results.length} 通过</strong></header>
<ul>${results.map((r) => `<li><b>${escape(r.name)}</b><span>${escape(r.detail)}</span><em class="${r.ok ? '' : 'fail'}">${r.ok ? '通过' : '异常'}</em></li>`).join('')}</ul>
<small>${process.platform} · ${process.arch}　${new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC</small></main></html>`
      writeFileSync(`${output}/index.html`, html)
      await page.goto(pathToFileURL(resolve(output, 'index.html')).href)
      assert.equal(await page.locator('li').count(), results.length)
      await page.screenshot({ path: `${output}/report.png`, fullPage: true, timeout: 10000 })
    }
  } finally {
    await browser.close()
  }
} catch (error) {
  process.exitCode = 1
  console.error('请确认已安装 Playwright Chromium，并检查报告输出。', error)
}
for (const item of results) console.log(`${item.ok ? '✓' : '✗'} ${item.name}　${item.detail}`)
