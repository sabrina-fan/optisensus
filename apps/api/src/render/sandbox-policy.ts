import { renderFail } from './errors.ts'
import { SANDBOX_LIMITS } from './sandbox-config.ts'
import { dockerSandboxRunArgs } from './sandbox-docker.ts'

export { SANDBOX_LIMITS }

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
  return dockerSandboxRunArgs({
    image: options.image,
    mounts: [
      { hostPath: inputDir, sandboxPath: '/work/input', readOnly: true },
      { hostPath: outputDir, sandboxPath: '/work/output', readOnly: false },
    ],
    command: options.command,
  })
}
