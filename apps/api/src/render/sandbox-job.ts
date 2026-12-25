import { isAbsolute, relative, resolve, sep } from 'node:path'
import type { SandboxRuntimeConfig } from './sandbox-config.ts'
import type { SandboxMount } from './sandbox-types.ts'
import { renderFail } from './errors.ts'
import type { SandboxScratch } from './scratch.ts'

const MOUNT_PATH_FORBIDDEN = /[:\n\r\0]/u

function normalizedHostPath(value: string, label: string): string {
  if (typeof value !== 'string' || !isAbsolute(value) || MOUNT_PATH_FORBIDDEN.test(value)) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱挂载路径不合法', `MOUNT:${label}`)
  }
  return resolve(value)
}

function normalizedSandboxPath(value: string): string {
  if (
    typeof value !== 'string' ||
    !isAbsolute(value) ||
    MOUNT_PATH_FORBIDDEN.test(value) ||
    value.split('/').some((segment) => segment === '.' || segment === '..')
  ) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱容器挂载路径不合法', 'MOUNT:sandboxPath')
  }
  if (value !== '/work' && !value.startsWith('/work/')) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱容器挂载必须位于 /work 下', 'MOUNT:sandboxPath')
  }
  return value
}

function validateMount(mount: SandboxMount, targetIndex: Map<string, string>): SandboxMount {
  const hostPath = normalizedHostPath(mount.hostPath, 'hostPath')
  const sandboxPath = normalizedSandboxPath(mount.sandboxPath)
  if (targetIndex.has(sandboxPath)) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱容器挂载目标重复', 'MOUNT:sandboxPath')
  }
  targetIndex.set(sandboxPath, hostPath)
  return { hostPath, sandboxPath, readOnly: mount.readOnly }
}

export function buildSandboxMounts(
  scratch: SandboxScratch,
  extraMounts: readonly SandboxMount[] = [],
): SandboxMount[] {
  const raw: SandboxMount[] = [
    { hostPath: scratch.inputDir, sandboxPath: '/work/input', readOnly: true },
    { hostPath: scratch.framesDir, sandboxPath: '/work/frames', readOnly: true },
    { hostPath: scratch.workDir, sandboxPath: '/work/work', readOnly: false },
    { hostPath: scratch.outputDir, sandboxPath: '/work/output', readOnly: false },
    { hostPath: scratch.stageDir, sandboxPath: '/work/stage', readOnly: false },
    { hostPath: scratch.profileDir, sandboxPath: '/work/profile', readOnly: false },
    ...extraMounts,
  ]
  const targets = new Map<string, string>()
  return raw.map((mount) => validateMount(mount, targets))
}

function implicitContainerPath(value: string): boolean {
  return value === '/work' || value.startsWith('/work/')
}

function matchingMount(
  mounts: readonly SandboxMount[],
  hostPath: string,
): { mount: SandboxMount; rest: string } | undefined {
  let best: { mount: SandboxMount; rest: string } | undefined
  for (const mount of mounts) {
    const rel = relative(mount.hostPath, hostPath)
    if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) {
      if (best === undefined || mount.hostPath.length > best.mount.hostPath.length) {
        best = { mount, rest: rel }
      }
    }
  }
  return best
}

export function mapHostPath(
  config: SandboxRuntimeConfig,
  mounts: readonly SandboxMount[],
  hostPath: string,
  label = 'path',
): string {
  if (config.driver === 'local') return hostPath
  if (typeof hostPath !== 'string' || !isAbsolute(hostPath) || hostPath.includes('\0')) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱路径必须为绝对路径', `SANDBOX_PATH:${label}`)
  }
  const resolved = resolve(hostPath)
  if (implicitContainerPath(resolved)) return resolved
  const matched = matchingMount(mounts, resolved)
  if (matched === undefined) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱路径未映射到容器工作目录', `SANDBOX_PATH:${label}`)
  }
  const { mount, rest } = matched
  if (rest === '') return mount.sandboxPath
  const segments = rest.split(sep)
  if (segments.some((segment) => segment === '..')) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱路径越界', `SANDBOX_PATH:${label}`)
  }
  return `${mount.sandboxPath}/${segments.join('/')}`
}

export function mapArgsToSandbox(
  config: SandboxRuntimeConfig,
  mounts: readonly SandboxMount[],
  args: readonly string[],
): string[] {
  if (config.driver === 'local') return [...args]
  return args.map((arg) => {
    if (!arg.startsWith('/')) return arg
    return mapHostPath(config, mounts, arg, 'argument')
  })
}
