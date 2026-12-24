import { renderFail } from './errors.ts'

export const SANDBOX_PROFILE = 'optisensus-render-sandbox@1'

export const SANDBOX_ENV_ALLOWLIST = [
  'PATH',
  'LANG',
  'LC_ALL',
  'TMPDIR',
  'HOME',
  'XDG_CONFIG_HOME',
  'XDG_CACHE_HOME',
  'NODE_ENV',
] as const

export const SANDBOX_NETWORK_ALLOWLIST = ['data:', 'about:'] as const

export const SANDBOX_LIMITS = {
  cpus: 1,
  memoryBytes: 1024 * 1024 * 1024,
  pids: 64,
  tempDiskBytes: 1024 * 1024 * 1024,
  maxWallClockMs: 120_000,
} as const

type SandboxMount = {
  source: 'job-input' | 'job-output'
  target: '/work/input' | '/work/output'
  mode: 'ro' | 'rw'
}

export type SandboxPlan = {
  profile: string
  network: {
    mode: 'none'
    allowlist: readonly string[]
    blockAllExternal: true
    cdpRequestGuard: true
  }
  env: { allowlist: readonly string[]; inheritHost: false; platformCredentials: 'cleared' }
  filesystem: {
    rootfs: 'read-only'
    inputs: 'read-only'
    outputs: 'staging-write'
    mounts: readonly SandboxMount[]
    scratchCleanup: 'always'
  }
  limits: {
    cpus: number
    memoryBytes: number
    pids: number
    tempDiskBytes: number
    timeoutMs: number
  }
  tempFiles: {
    cleanupOnSuccess: true
    cleanupOnFailure: true
    cleanupOnTimeout: true
    publish: 'atomic-rename'
  }
  versions: { sandbox: string }
}

export function buildSandboxPlan(timeoutMs: number): SandboxPlan {
  return {
    profile: SANDBOX_PROFILE,
    network: {
      mode: 'none',
      allowlist: SANDBOX_NETWORK_ALLOWLIST,
      blockAllExternal: true,
      cdpRequestGuard: true,
    },
    env: {
      allowlist: SANDBOX_ENV_ALLOWLIST,
      inheritHost: false,
      platformCredentials: 'cleared',
    },
    filesystem: {
      rootfs: 'read-only',
      inputs: 'read-only',
      outputs: 'staging-write',
      mounts: [
        { source: 'job-input', target: '/work/input', mode: 'ro' },
        { source: 'job-output', target: '/work/output', mode: 'rw' },
      ],
      scratchCleanup: 'always',
    },
    limits: {
      cpus: SANDBOX_LIMITS.cpus,
      memoryBytes: SANDBOX_LIMITS.memoryBytes,
      pids: SANDBOX_LIMITS.pids,
      tempDiskBytes: SANDBOX_LIMITS.tempDiskBytes,
      timeoutMs,
    },
    tempFiles: {
      cleanupOnSuccess: true,
      cleanupOnFailure: true,
      cleanupOnTimeout: true,
      publish: 'atomic-rename',
    },
    versions: { sandbox: SANDBOX_PROFILE },
  }
}

export type SandboxEnvPaths = {
  tmpDir: string
  homeDir: string
  configDir: string
  cacheDir: string
}

export function buildSandboxEnv(paths: SandboxEnvPaths): NodeJS.ProcessEnv {
  return {
    PATH: '/usr/bin:/bin',
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    TMPDIR: paths.tmpDir,
    HOME: paths.homeDir,
    XDG_CONFIG_HOME: paths.configDir,
    XDG_CACHE_HOME: paths.cacheDir,
    NODE_ENV: 'production',
  }
}

const ALLOWED_ENV: ReadonlySet<string> = new Set(SANDBOX_ENV_ALLOWLIST)

export function assertSandboxEnv(env: Record<string, string | undefined>): void {
  for (const [key, value] of Object.entries(env)) {
    if (!ALLOWED_ENV.has(key)) {
      renderFail('RENDER_ENV_FORBIDDEN', `沙箱环境变量不在白名单：${key}`, `ENV:${key}`)
    }
    if (typeof value !== 'string' || value.includes('\0')) {
      renderFail('RENDER_ENV_FORBIDDEN', `沙箱环境变量值不合法：${key}`, `ENV_VALUE:${key}`)
    }
  }
}

export function isAllowedSandboxUrl(url: string): boolean {
  const lowered = url.toLowerCase()
  return SANDBOX_NETWORK_ALLOWLIST.some((scheme) => lowered.startsWith(scheme))
}

export type DockerSandboxOptions = {
  image: string
  inputDir: string
  outputDir: string
  command: readonly string[]
}

function assertMountPath(value: string, label: string): string {
  if (!value.startsWith('/') || /[:\n\r\0]/u.test(value)) {
    renderFail('RENDER_PATH_FORBIDDEN', `沙箱挂载路径不合法：${label}`, `MOUNT:${label}`)
  }
  return value
}

export function sandboxDockerArgs(options: DockerSandboxOptions): string[] {
  const inputDir = assertMountPath(options.inputDir, 'inputDir')
  const outputDir = assertMountPath(options.outputDir, 'outputDir')
  const env: Record<string, string> = {
    PATH: '/usr/bin:/bin',
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    TMPDIR: '/tmp',
    HOME: '/tmp',
    XDG_CONFIG_HOME: '/tmp',
    XDG_CACHE_HOME: '/tmp',
    NODE_ENV: 'production',
  }
  assertSandboxEnv(env)
  const envArgs = Object.entries(env).flatMap(([key, value]) => ['--env', `${key}=${value}`])
  return [
    'run',
    '--rm',
    '--network=none',
    '--read-only',
    '--cap-drop=ALL',
    '--security-opt',
    'no-new-privileges',
    '--pids-limit',
    String(SANDBOX_LIMITS.pids),
    '--memory',
    `${Math.round(SANDBOX_LIMITS.memoryBytes / (1024 * 1024))}m`,
    '--cpus',
    String(SANDBOX_LIMITS.cpus),
    '--user',
    '65534:65534',
    '-v',
    `${inputDir}:/work/input:ro`,
    '-v',
    `${outputDir}:/work/output:rw`,
    '--tmpfs',
    '/tmp:rw,noexec,nosuid,nodev,size=64m',
    ...envArgs,
    options.image,
    ...options.command,
  ]
}
