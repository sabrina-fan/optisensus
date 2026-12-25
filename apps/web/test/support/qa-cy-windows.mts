import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { networkInterfaces } from 'node:os'
import { mkdir, writeFile } from 'node:fs/promises'
import { createServer, connect, type Server, type Socket } from 'node:net'
import { resolve } from 'node:path'
import { qaCyEvidenceDir } from './qa-cy-web-services.mts'
import { sha256Hex } from './qa-cy-media-checks.mts'

type WindowsProjectCheck = {
  label: string
  projectId: string
  currentRevision: number
  nextRevision: number
  marker: string
}

export type WindowsCheckInput = {
  webBase: string
  platformUrl: string
  workspaceId: string
  email: string
  password: string
  projects: WindowsProjectCheck[]
  evidencePrefix: string
}

type WindowsResult = {
  ok: boolean
  platform: string
  browserVersion: string
  screenshot?: string
  checks?: {
    label: string
    projectId: string
    before: Record<string, unknown>
    after: Record<string, unknown>
    ok: boolean
    screenshot?: string
  }[]
  requests?: string[]
  external?: string[]
}

function macHost(): string {
  if (process.env.QA_CY_MAC_HOST) return process.env.QA_CY_MAC_HOST
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal && entry.address.startsWith('100.')) {
        return entry.address
      }
    }
  }
  throw new Error('未找到 Tailscale 地址，请设置 QA_CY_MAC_HOST')
}

function startRelay(host: string, port: number): Promise<Server> {
  const server = createServer((client: Socket) => {
    const upstream = connect({ host: '127.0.0.1', port })
    client.on('error', () => upstream.destroy())
    upstream.on('error', () => client.destroy())
    client.pipe(upstream).pipe(client)
  })
  return new Promise((resolveServer, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => resolveServer(server))
  })
}

function ssh(args: readonly string[], input?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('ssh', ['-o', 'ConnectTimeout=10', 'sunlan', ...args], {
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    const out: Buffer[] = []
    const err: Buffer[] = []
    let bytes = 0
    const timer = setTimeout(() => {
      child.kill('SIGTERM')
      reject(new Error('ssh 命令超时'))
    }, 180000)
    child.stdout.on('data', (chunk: Buffer) => {
      bytes += chunk.length
      if (bytes > 64 * 1024 * 1024) {
        child.kill('SIGTERM')
        reject(new Error('ssh 输出超过上限'))
        return
      }
      out.push(chunk)
    })
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk))
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      const stdout = Buffer.concat(out).toString('utf8')
      const stderr = Buffer.concat(err).toString('utf8')
      if (code === 0) resolve(stdout)
      else reject(new Error(`ssh 失败 (${code}): ${stderr} ${stdout.slice(0, 1000)}`))
    })
    child.stdin.end(input ?? '')
  })
}

async function addPortProxy(host: string, ports: readonly number[]): Promise<number[]> {
  const added: number[] = []
  for (const port of ports) {
    await ssh([
      'netsh',
      'interface',
      'portproxy',
      'add',
      'v4tov4',
      'listenaddress=127.0.0.1',
      `listenport=${port}`,
      `connectaddress=${host}`,
      `connectport=${port}`,
    ])
    added.push(port)
  }
  return added
}

async function removePortProxy(ports: readonly number[]): Promise<void> {
  for (const port of ports) {
    await ssh([
      'netsh',
      'interface',
      'portproxy',
      'delete',
      'v4tov4',
      'listenaddress=127.0.0.1',
      `listenport=${port}`,
    ]).catch(() => undefined)
  }
}

const WINDOWS_DRIVER = String.raw`
const state = __STATE__;
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFile(file, timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (fs.existsSync(file)) {
      const text = fs.readFileSync(file, 'utf8').trim();
      if (text) return text;
    }
    await sleep(100);
  }
  throw new Error('timeout waiting ' + file);
}
async function main() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'qacy-win-'));
  const child = spawn(state.chrome, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--ignore-certificate-errors',
    '--remote-debugging-port=0', '--remote-allow-origins=*', '--window-size=1440,1100',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: 'ignore' });
  try {
    const raw = await waitFile(path.join(profile, 'DevToolsActivePort'), 20000);
    const debugPort = raw.split(/\r?\n/)[0];
    const version = await (await fetch('http://127.0.0.1:' + debugPort + '/json/version')).json();
    const ws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve);
      ws.addEventListener('error', reject);
    });
    let nextId = 0;
    const pending = new Map();
    const requests = [];
    const external = [];
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id) {
        const entry = pending.get(msg.id);
        if (!entry) return;
        pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(JSON.stringify(msg.error)));
        else entry.resolve(msg.result || {});
        return;
      }
      if (msg.method === 'Network.requestWillBeSent') {
        const url = (msg.params && msg.params.request && msg.params.request.url) || '';
        requests.push(url);
        if (/^https?:/i.test(url) && !/^https?:\/\/127\.0\.0\.1(?::\d+)?\//.test(url)) external.push(url);
      }
    });
    const send = (method, params, sid) => new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params: params || {}, ...(sid ? { sessionId: sid } : {}) }));
    });
    const created = await send('Target.createTarget', { url: 'about:blank' });
    const attached = await send('Target.attachToTarget', { targetId: created.targetId, flatten: true });
    const pageSend = (method, params) => send(method, params, attached.sessionId);
    await pageSend('Page.enable');
    await pageSend('Runtime.enable');
    await pageSend('Network.enable');
    const evaluate = async (expression) => {
      const result = await pageSend('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
      return result.result && result.result.value;
    };
    const waitFor = async (expression, timeoutMs) => {
      const end = Date.now() + (timeoutMs || 60000);
      let last;
      while (Date.now() < end) {
        try { last = await evaluate('Boolean(' + expression + ')'); if (last) return; } catch (error) { last = String(error); }
        await sleep(250);
      }
      throw new Error('waitFor timeout: ' + expression + ' last=' + last);
    };
    const setInput = (selector, value) => evaluate('(() => { const el = document.querySelector(' + JSON.stringify(selector) + '); if (!el) return false; const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; setter.call(el, ' + JSON.stringify(value) + '); el.dispatchEvent(new Event("input", { bubbles: true })); return true; })()');
    const readEditor = () => evaluate('(() => ({ path: location.pathname, revision: document.querySelector("[data-testid=editor-current-revision]") && document.querySelector("[data-testid=editor-current-revision]").getAttribute("data-revision"), history: (document.querySelector("[data-testid=editor-history-count]") || {}).textContent || "", subtitles: Array.from(document.querySelectorAll("[data-testid=editor-draft-subtitle-text]")).map((node) => node.value), replacements: document.querySelectorAll("[data-testid=editor-replacement-row]").length }))()');
    await pageSend('Page.navigate', { url: 'http://127.0.0.1:' + state.webPort + '/login' });
    await waitFor('document.querySelector("[data-testid=login-email]")', 30000);
    await setInput('[data-testid=login-email]', state.email);
    await setInput('[data-testid=login-password]', state.password);
    await evaluate('document.querySelector("[data-testid=login-submit]").click()');
    await waitFor('location.pathname === "/workbench"', 30000);
    const checks = [];
    for (const project of state.projects) {
      const url = 'http://127.0.0.1:' + state.webPort + '/workbench/cy/projects/' + project.projectId + '/editor?workspaceId=' + encodeURIComponent(state.workspaceId);
      await pageSend('Page.navigate', { url });
      await waitFor('document.querySelector("[data-testid=editor-current-revision]") && document.querySelector("[data-testid=editor-current-revision]").getAttribute("data-revision") === ' + JSON.stringify(String(project.currentRevision)), 60000);
      await waitFor('document.querySelector("[data-testid=editor-draft-subtitle-text]")', 30000);
      await waitFor('document.querySelector("[data-testid=editor-save]") && !document.querySelector("[data-testid=editor-save]").disabled', 60000);
      const before = await readEditor();
      const nextText = String(before.subtitles[0] || '') + project.marker;
      await setInput('[data-testid=editor-draft-subtitle-text]', nextText);
      await sleep(300);
      await evaluate('document.querySelector("[data-testid=editor-save]").click()');
      await waitFor('document.querySelector("[data-testid=editor-current-revision]").getAttribute("data-revision") === ' + JSON.stringify(String(project.nextRevision)), 60000);
      const after = await readEditor();
      const notice = await evaluate('(document.querySelector("[data-testid=editor-notice]") || {}).textContent || ""');
      const errors = await evaluate('document.querySelectorAll("[data-testid=editor-error]").length');
      const ok = String(after.revision) === String(project.nextRevision) && String(after.history).includes(String(project.nextRevision + 1)) && String(after.subtitles[0] || '').includes(project.marker) && errors === 0;
      const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
      checks.push({ label: project.label, projectId: project.projectId, before, after, notice, errors, ok, screenshot: shot.data });
    }
    ws.close();
    process.stdout.write(JSON.stringify({ ok: checks.every((item) => item.ok) && external.length === 0, platform: process.platform, browserVersion: version.Browser, checks, requests, external }));
  } finally {
    try { spawnSync('taskkill', ['/F', '/T', '/PID', String(child.pid)], { stdio: 'ignore' }); } catch {}
    child.kill();
    await sleep(600).catch(() => undefined);
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 }); } catch {}
  }
}
main().catch((error) => { console.error((error && error.stack) || String(error)); process.exit(1); });
`

async function saveScreenshots(
  prefix: string,
  result: WindowsResult,
): Promise<{ checks: WindowsResult['checks']; files: Record<string, string> }> {
  const checks = result.checks ?? []
  const files: Record<string, string> = {}
  for (const check of checks) {
    if (check.screenshot) {
      const bytes = Buffer.from(check.screenshot, 'base64')
      const name = `${prefix}-${check.label}.png`
      await writeFile(resolve(qaCyEvidenceDir, name), bytes)
      files[check.label] = `${name}:${sha256Hex(bytes)}`
      delete check.screenshot
    }
  }
  delete result.screenshot
  return { checks, files }
}

export async function runQaWindowsCrossMachine(input: WindowsCheckInput): Promise<Record<string, unknown>> {
  await mkdir(qaCyEvidenceDir, { recursive: true })
  const host = macHost()
  const webPort = new URL(input.webBase).port
  const platformPort = new URL(input.platformUrl).port
  const ports = [...new Set([webPort, platformPort].map(Number))]
  const servers: Server[] = []
  let added: number[] = []
  try {
    for (const port of ports) servers.push(await startRelay(host, port))
    added = await addPortProxy(host, ports)
    const state = {
      chrome: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      webPort: Number(webPort),
      workspaceId: input.workspaceId,
      email: input.email,
      password: input.password,
      projects: input.projects,
    }
    const stdout = await ssh(['node', '-'], WINDOWS_DRIVER.replace('__STATE__', JSON.stringify(state)))
    const result = JSON.parse(stdout) as WindowsResult
    assert.equal(result.ok, true, `Windows 跨机编辑未通过: ${stdout}`)
    const saved = await saveScreenshots(input.evidencePrefix, result)
    return {
      ok: result.ok,
      platform: result.platform,
      browserVersion: result.browserVersion,
      relayHost: host,
      relayedPorts: ports,
      checks: saved.checks,
      screenshotFiles: saved.files,
      requests: (result.requests ?? []).map((url) => url.split('?')[0]),
      external: result.external,
    }
  } finally {
    await removePortProxy(added)
    await Promise.all(servers.map((server) => new Promise<void>((done) => server.close(() => done()))))
  }
}
