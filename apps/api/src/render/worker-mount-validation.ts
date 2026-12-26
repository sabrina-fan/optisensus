import { lstat, realpath } from 'node:fs/promises'
import { basename, resolve, sep } from 'node:path'
import { RenderError, renderFail } from './errors.ts'
import type { SandboxToolRole } from './sandbox-config.ts'
import type { SandboxMount } from './sandbox-types.ts'
import { isInsideRoot } from './scratch.ts'
import { workerStateDir } from './worker-ledger.ts'
import { invalidWorkerRequest } from './worker-protocol.ts'
import type { RenderWorkerConfig } from './worker-config.ts'

const MAX_MOUNTS = 16
const MAX_ARGS = 512
const MAX_ARG_CHARS = 65_536
const MAX_CHROMIUM_DIMENSION = 16_384

const MOUNT_MODES: Readonly<Record<string, boolean>> = {
  '/work/input': true,
  '/work/frames': true,
  '/work/work': false,
  '/work/output': false,
  '/work/stage': false,
  '/work/profile': false,
  '/work/stage-out': false,
}

const CHROMIUM_EXACT_ARGS: ReadonlySet<string> = new Set([
  '--no-sandbox',
  '--disable-gpu',
  '--disable-dev-shm-usage',
  '--hide-scrollbars',
  '--mute-audio',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-sync',
  '--disable-default-apps',
  '--disable-extensions',
  '--disable-breakpad',
  '--disable-crash-reporter',
  '--disable-domain-reliability',
  '--no-pings',
  '--metrics-recording-only',
  '--disable-features=Translate,MediaRouter,OptimizationHints',
  '--host-resolver-rules=MAP * ~NOTFOUND',
  '--force-device-scale-factor=1',
  '--remote-debugging-pipe',
  'about:blank',
])

const URL_SCHEME = /[A-Za-z][A-Za-z0-9+.-]*:\/\//u
const ABSOLUTE_PATH_TOKEN = /(?:^|[=,'"\s:;])(\/[A-Za-z0-9._~@%+-]+(?:\/[A-Za-z0-9._~@%+-]*)*)/gu
const CONTROL_CHARS = /[\0\r\n]/u
const CHROMIUM_WINDOW = /^--window-size=(\d+),(\d+)$/u
const CHROMIUM_PROFILE = /^--user-data-dir=(\/work\/profile(?:\/[A-Za-z0-9._-]+)*)$/u

type RawRecord = Record<string, unknown>

function isRecord(value: unknown): value is RawRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function badRequest(detail: string): never {
  return invalidWorkerRequest(detail, '渲染工作进程请求格式不合法')
}

function badArg(arg: string): boolean {
  return arg.length > MAX_ARG_CHARS || CONTROL_CHARS.test(arg)
}

function parseMount(raw: unknown): SandboxMount {
  if (!isRecord(raw)) badRequest('WORKER_REQUEST:mounts')
  if (
    typeof raw.hostPath !== 'string' ||
    typeof raw.sandboxPath !== 'string' ||
    typeof raw.readOnly !== 'boolean'
  ) {
    badRequest('WORKER_REQUEST:mounts')
  }
  if (CONTROL_CHARS.test(raw.hostPath) || !raw.hostPath.startsWith('/') || raw.hostPath.length === 0) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱挂载路径不合法', 'MOUNT:hostPath')
  }
  if (!Object.hasOwn(MOUNT_MODES, raw.sandboxPath)) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱容器挂载路径不在白名单', `MOUNT:${raw.sandboxPath}`)
  }
  if (raw.readOnly !== MOUNT_MODES[raw.sandboxPath]) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱容器挂载只读属性与白名单不符', `MOUNT:${raw.sandboxPath}`)
  }
  return { hostPath: raw.hostPath, sandboxPath: raw.sandboxPath, readOnly: raw.readOnly }
}

function commonAncestor(paths: readonly string[]): string {
  const roots = paths.map((path) => resolve(path).split(sep).filter(Boolean))
  const first = roots[0] ?? []
  const shared: string[] = []
  for (let index = 0; index < first.length; index += 1) {
    const segment = first[index]!
    if (!roots.every((parts) => parts[index] === segment)) break
    shared.push(segment)
  }
  return `${sep}${shared.join(sep)}`
}

function overlaps(left: string, right: string): boolean {
  return isInsideRoot(left, right) || isInsideRoot(right, left)
}

function resolveHostTarget(
  mount: SandboxMount,
  workRoot: string,
  stateDir: string,
  seen: { targets: Set<string>; hosts: Set<string> },
): string {
  if (seen.targets.has(mount.sandboxPath)) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱容器挂载目标重复', 'MOUNT:sandboxPath')
  }
  seen.targets.add(mount.sandboxPath)
  const hostPath = resolve(mount.hostPath)
  if (seen.hosts.has(hostPath)) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱挂载路径重复', 'MOUNT:hostPath')
  }
  seen.hosts.add(hostPath)
  if (!isInsideRoot(workRoot, hostPath) || hostPath === workRoot) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱挂载路径超出工作根目录', `MOUNT:${basename(hostPath)}`)
  }
  if (isInsideRoot(stateDir, hostPath) || isInsideRoot(hostPath, stateDir)) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱挂载路径不得触及工作进程状态目录', 'MOUNT:state')
  }
  return hostPath
}

async function directoryRealpath(hostPath: string): Promise<string> {
  let info
  try {
    info = await lstat(hostPath)
  } catch (error) {
    if (error instanceof RenderError) throw error
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱挂载目录不存在', `MOUNT:${basename(hostPath)}`)
  }
  if (!info.isDirectory()) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱挂载路径必须为目录', `MOUNT:${basename(hostPath)}`)
  }
  try {
    return await realpath(hostPath)
  } catch {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱挂载目录不存在', `MOUNT:${basename(hostPath)}`)
  }
}

function assertRealTarget(
  realHost: string,
  hostPath: string,
  realWorkRoot: string,
  realStateDir: string,
  seenRealHosts: Set<string>,
): void {
  if (!isInsideRoot(realWorkRoot, realHost) || realHost === realWorkRoot) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱挂载路径真实路径超出工作根目录', `MOUNT:${basename(hostPath)}`)
  }
  if (isInsideRoot(realStateDir, realHost) || isInsideRoot(realHost, realStateDir)) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱挂载路径真实路径不得触及工作进程状态目录', 'MOUNT:state')
  }
  if (seenRealHosts.has(realHost)) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱挂载真实路径重复', 'MOUNT:hostPath')
  }
  seenRealHosts.add(realHost)
}

function assertSingleJobRoot(
  hosts: readonly string[],
  root: string,
  message: string,
  detail = 'MOUNT:job-root',
): string {
  const jobRoot = commonAncestor(hosts)
  if (jobRoot === root || !isInsideRoot(root, jobRoot)) renderFail('RENDER_PATH_FORBIDDEN', message, detail)
  return jobRoot
}

function assertNoOverlap(paths: readonly string[], detail: string): void {
  for (let left = 0; left < paths.length; left += 1) {
    for (let right = left + 1; right < paths.length; right += 1) {
      if (overlaps(paths[left]!, paths[right]!)) {
        renderFail('RENDER_PATH_FORBIDDEN', '沙箱挂载路径不得嵌套重叠', detail)
      }
    }
  }
}

export async function validateMounts(
  raw: unknown,
  config: RenderWorkerConfig,
  realWorkRoot: string,
  realStateDir: string,
): Promise<SandboxMount[]> {
  if (!Array.isArray(raw) || raw.length > MAX_MOUNTS) badRequest('WORKER_REQUEST:mounts')
  const mounts = raw.map(parseMount)
  if (mounts.length === 0) return []
  const workRoot = resolve(config.workRoot)
  const stateDir = resolve(workerStateDir(config.workRoot))
  const seen = { targets: new Set<string>(), hosts: new Set<string>() }
  const seenRealHosts = new Set<string>()
  const resolvedHosts: string[] = []
  const realHosts: string[] = []
  for (const mount of mounts) {
    const hostPath = resolveHostTarget(mount, workRoot, stateDir, seen)
    const realHost = await directoryRealpath(hostPath)
    assertRealTarget(realHost, hostPath, realWorkRoot, realStateDir, seenRealHosts)
    resolvedHosts.push(hostPath)
    realHosts.push(realHost)
  }
  const jobRoot = assertSingleJobRoot(resolvedHosts, workRoot, '沙箱挂载必须同属单一作业目录')
  assertSingleJobRoot(realHosts, realWorkRoot, '沙箱挂载真实路径必须同属单一作业目录')
  if (isInsideRoot(jobRoot, stateDir)) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱挂载不得包含工作进程状态目录', 'MOUNT:state')
  }
  assertNoOverlap(resolvedHosts, 'MOUNT:overlap')
  assertNoOverlap(realHosts, 'MOUNT:overlap')
  return mounts.map((mount, index) => ({ ...mount, hostPath: resolvedHosts[index]! }))
}

function validateMappedWorkPath(path: string, mounts: readonly SandboxMount[], detail: string): void {
  if (path === '/work') renderFail('RENDER_PATH_FORBIDDEN', '沙箱参数路径不得指向 /work 根', detail)
  const segments = path.split('/').slice(1)
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱参数路径包含非法段', detail)
  }
  if (!mounts.some((mount) => path === mount.sandboxPath || path.startsWith(`${mount.sandboxPath}/`))) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱参数路径未映射到挂载目录', detail)
  }
}

function validateShellArgs(args: readonly string[]): void {
  if (args.length !== 2 || args[0] !== '-c') badRequest('WORKER_REQUEST:args')
  if (args.some(badArg)) badRequest('WORKER_REQUEST:args')
}

function validateChromiumWindow(arg: string): boolean {
  const window = CHROMIUM_WINDOW.exec(arg)
  if (window === null) return false
  const width = Number(window[1])
  const height = Number(window[2])
  if (width <= 0 || height <= 0 || width > MAX_CHROMIUM_DIMENSION || height > MAX_CHROMIUM_DIMENSION) {
    badRequest('WORKER_REQUEST:args')
  }
  return true
}

function validateChromiumProfile(arg: string, mounts: readonly SandboxMount[]): boolean {
  if (CHROMIUM_PROFILE.exec(arg) === null) return false
  if (!mounts.some((mount) => mount.sandboxPath === '/work/profile' && !mount.readOnly)) {
    renderFail('RENDER_PATH_FORBIDDEN', 'Chromium profile 挂载缺失', 'MOUNT:/work/profile')
  }
  return true
}

function validateChromiumArg(arg: string, mounts: readonly SandboxMount[]): void {
  if (badArg(arg)) badRequest('WORKER_REQUEST:args')
  if (CHROMIUM_EXACT_ARGS.has(arg)) return
  if (validateChromiumWindow(arg)) return
  if (validateChromiumProfile(arg, mounts)) return
  renderFail('RENDER_SANDBOX_UNAVAILABLE', 'Chromium 参数不在白名单', 'WORKER_CHROMIUM_ARGS')
}

function validateChromiumArgs(args: readonly string[], mounts: readonly SandboxMount[]): void {
  if (args.length > 64) badRequest('WORKER_REQUEST:args')
  for (const arg of args) validateChromiumArg(arg, mounts)
}

function validateToolArg(arg: string, mounts: readonly SandboxMount[]): void {
  if (badArg(arg)) badRequest('WORKER_REQUEST:args')
  if (URL_SCHEME.test(arg)) {
    renderFail('RENDER_NETWORK_FORBIDDEN', '沙箱工具参数禁止外部协议', 'WORKER_ARG_SCHEME')
  }
  ABSOLUTE_PATH_TOKEN.lastIndex = 0
  for (let match = ABSOLUTE_PATH_TOKEN.exec(arg); match !== null; match = ABSOLUTE_PATH_TOKEN.exec(arg)) {
    const path = match[1]!
    if (path === '/work' || path.startsWith('/work/')) {
      validateMappedWorkPath(path, mounts, 'WORKER_ARG_PATH')
      continue
    }
    if (path === '/dev/null' || path === '/dev/zero' || path === '/tmp' || path.startsWith('/tmp/')) {
      continue
    }
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱工具参数包含未授权宿主路径', 'WORKER_ARG_PATH')
  }
}

function validateToolArgs(args: readonly string[], mounts: readonly SandboxMount[]): void {
  for (const arg of args) validateToolArg(arg, mounts)
}

function validateArgTerminology(
  role: SandboxToolRole,
  args: readonly string[],
  mounts: readonly SandboxMount[],
  allowShell: boolean,
): void {
  if (role === 'shell') {
    if (!allowShell) {
      renderFail('RENDER_SANDBOX_UNAVAILABLE', '容器沙箱禁止 shell 角色', 'WORKER_TOOL:shell')
    }
    validateShellArgs(args)
    return
  }
  if (role === 'chromium') {
    validateChromiumArgs(args, mounts)
    return
  }
  validateToolArgs(args, mounts)
}

export function validateArgs(
  raw: unknown,
  role: SandboxToolRole,
  mounts: readonly SandboxMount[],
  allowShell: boolean,
): string[] {
  if (!Array.isArray(raw) || raw.length > MAX_ARGS) badRequest('WORKER_REQUEST:args')
  const args: string[] = []
  for (const arg of raw) {
    if (typeof arg !== 'string') badRequest('WORKER_REQUEST:args')
    args.push(arg)
  }
  validateArgTerminology(role, args, mounts, allowShell)
  return args
}
