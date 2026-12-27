import { renderFail } from './errors.ts'

type SandboxDriver = 'local' | 'docker'

export type SandboxToolRole = 'ffmpeg' | 'ffprobe' | 'chromium' | 'shell'

type SandboxContainerTools = {
  ffmpeg: string
  ffprobe: string
  chromium: string
  shell: string
}

export type SandboxIdentity = {
  uid: number
  gid: number
}

export type SandboxRuntimeConfig = {
  driver: SandboxDriver
  image?: string
  dockerContext?: string
  dockerBin: string
  containerTools: SandboxContainerTools
  uid: number
  gid: number
}

const DEFAULT_CONTAINER_CHROMIUM_PATH = '/opt/render-sandbox/bin/chromium'
const MIB = 1024 * 1024
const TEMP_DISK_BYTES = 1024 * MIB
const TMPFS_BYTES = 512 * MIB
const MAX_ID = 2_147_483_647

export const SANDBOX_LIMITS = {
  cpus: 1,
  memoryBytes: 1024 * MIB,
  pids: 256,
  tempDiskBytes: TEMP_DISK_BYTES,
  tmpfsBytes: TMPFS_BYTES,
  maxWallClockMs: 120_000,
  diskCheckIntervalMs: 250,
} as const

export const SANDBOX_CONTAINER_LABEL = 'optisensus.render.sandbox=1'
export const SANDBOX_JOB_LABEL_PREFIX = 'optisensus.render.job='
export const SANDBOX_OWNER_LABEL_KEY = 'optisensus.render.owner'
export const SANDBOX_OWNER_LABEL_PREFIX = `${SANDBOX_OWNER_LABEL_KEY}=`

const OWNER_SCOPE_PATTERN = /^[0-9a-f]{64}$/u

export function isSandboxOwnerScope(value: unknown): value is string {
  return typeof value === 'string' && OWNER_SCOPE_PATTERN.test(value)
}

export const CONTAINER_SANDBOX_ENV = {
  PATH: '/usr/bin:/bin',
  LANG: 'C.UTF-8',
  LC_ALL: 'C.UTF-8',
  TMPDIR: '/tmp',
  HOME: '/tmp',
  XDG_CONFIG_HOME: '/tmp',
  XDG_CACHE_HOME: '/tmp',
  NODE_ENV: 'production',
} as const

const IMAGE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/@:-]*$/u
const CONTEXT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/u
const COMMAND_PATTERN = /^[^\s\0]+$/u
const ID_PATTERN = /^\d+$/u

function nonEmpty(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function failConfig(detail: string, message: string): never {
  return renderFail('RENDER_SANDBOX_UNAVAILABLE', message, detail)
}

function parseImage(raw: string | undefined): string | undefined {
  const image = nonEmpty(raw)
  if (image === undefined) return undefined
  if (image.length > 512 || !IMAGE_PATTERN.test(image)) {
    failConfig('CONFIG:OPTISENSUS_RENDER_SANDBOX_IMAGE', '渲染沙箱镜像配置不合法')
  }
  return image
}

function parseContext(raw: string | undefined): string | undefined {
  const context = nonEmpty(raw)
  if (context === undefined) return undefined
  if (!CONTEXT_PATTERN.test(context)) {
    failConfig('CONFIG:OPTISENSUS_RENDER_SANDBOX_DOCKER_CONTEXT', '渲染沙箱 Docker 上下文配置不合法')
  }
  return context
}

function parseCommand(raw: string | undefined, fallback: string, envKey: string): string {
  const value = nonEmpty(raw) ?? fallback
  if (!COMMAND_PATTERN.test(value) || value.startsWith('-')) {
    failConfig(`CONFIG:${envKey}`, '渲染沙箱工具配置不合法')
  }
  return value
}

function parseDockerBin(raw: string | undefined): string {
  return parseCommand(raw, 'docker', 'OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN')
}

function processIdentityPart(getter: (() => number) | undefined): number {
  const value = typeof getter === 'function' ? getter() : 65534
  return Number.isInteger(value) && value > 0 && value <= MAX_ID ? value : 65534
}

export function defaultSandboxIdentity(): SandboxIdentity {
  return {
    uid: processIdentityPart(process.getuid),
    gid: processIdentityPart(process.getgid),
  }
}

function parseIdentityPart(raw: string | undefined, fallback: number, envKey: string): number {
  if (raw === undefined) return fallback
  const trimmed = raw.trim()
  if (!ID_PATTERN.test(trimmed)) {
    failConfig(`CONFIG:${envKey}`, '渲染沙箱容器身份配置不合法')
  }
  const value = Number(trimmed)
  if (!Number.isSafeInteger(value) || value <= 0 || value > MAX_ID) {
    failConfig(`CONFIG:${envKey}`, '渲染沙箱容器身份必须为非 root UID/GID')
  }
  return value
}

function containerTools(env: Record<string, string | undefined>): SandboxContainerTools {
  return {
    ffmpeg: parseCommand(env.OPTISENSUS_RENDER_SANDBOX_FFMPEG, 'ffmpeg', 'OPTISENSUS_RENDER_SANDBOX_FFMPEG'),
    ffprobe: parseCommand(
      env.OPTISENSUS_RENDER_SANDBOX_FFPROBE,
      'ffprobe',
      'OPTISENSUS_RENDER_SANDBOX_FFPROBE',
    ),
    chromium: parseCommand(
      env.OPTISENSUS_RENDER_SANDBOX_CHROMIUM_PATH,
      DEFAULT_CONTAINER_CHROMIUM_PATH,
      'OPTISENSUS_RENDER_SANDBOX_CHROMIUM_PATH',
    ),
    shell: '/bin/sh',
  }
}

function parseDriver(raw: string | undefined): SandboxDriver | undefined {
  const value = nonEmpty(raw)
  if (value === undefined) return undefined
  if (value !== 'local' && value !== 'docker') {
    failConfig('CONFIG:OPTISENSUS_RENDER_SANDBOX_DRIVER', '渲染沙箱驱动配置不合法')
  }
  return value
}

function localConfig(identity: SandboxIdentity): SandboxRuntimeConfig {
  return {
    driver: 'local',
    dockerBin: 'docker',
    containerTools: {
      ffmpeg: 'ffmpeg',
      ffprobe: 'ffprobe',
      chromium: DEFAULT_CONTAINER_CHROMIUM_PATH,
      shell: '/bin/sh',
    },
    uid: identity.uid,
    gid: identity.gid,
  }
}

export function resolveSandboxRuntimeConfig(
  env: Record<string, string | undefined> = process.env,
): SandboxRuntimeConfig {
  const production = env.NODE_ENV === 'production'
  const driver = parseDriver(env.OPTISENSUS_RENDER_SANDBOX_DRIVER)
  const image = parseImage(env.OPTISENSUS_RENDER_SANDBOX_IMAGE)
  const dockerContext = parseContext(env.OPTISENSUS_RENDER_SANDBOX_DOCKER_CONTEXT)
  const dockerBin = parseDockerBin(env.OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN)
  const tools = containerTools(env)
  const defaults = defaultSandboxIdentity()
  const identity: SandboxIdentity = {
    uid: parseIdentityPart(env.OPTISENSUS_RENDER_SANDBOX_UID, defaults.uid, 'OPTISENSUS_RENDER_SANDBOX_UID'),
    gid: parseIdentityPart(env.OPTISENSUS_RENDER_SANDBOX_GID, defaults.gid, 'OPTISENSUS_RENDER_SANDBOX_GID'),
  }
  const effective = driver ?? (image === undefined ? undefined : 'docker')
  if (effective === 'local') {
    if (production) {
      failConfig('SANDBOX_DRIVER:local-forbidden-in-production', '生产环境禁止使用宿主机渲染沙箱')
    }
    return localConfig(identity)
  }
  if (effective === 'docker') {
    if (image === undefined) {
      failConfig('CONFIG:OPTISENSUS_RENDER_SANDBOX_IMAGE', '容器渲染沙箱缺少镜像配置')
    }
    return {
      driver: 'docker',
      image,
      ...(dockerContext === undefined ? {} : { dockerContext }),
      dockerBin,
      containerTools: tools,
      uid: identity.uid,
      gid: identity.gid,
    }
  }
  if (production) {
    failConfig(
      'SANDBOX_DRIVER:production-requires-docker',
      '生产环境未配置真实渲染沙箱运行时，拒绝回退宿主机',
    )
  }
  return failConfig('SANDBOX_DRIVER:explicit-driver-required', '未显式配置渲染沙箱驱动，拒绝回退宿主机')
}

export function containerToolCommand(config: SandboxRuntimeConfig, role: SandboxToolRole): string {
  return config.containerTools[role]
}
