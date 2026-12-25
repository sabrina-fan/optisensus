import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { permissionApiRequest, type ApiResult } from './permissions-web-api.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'

const VIDEO_CACHE = new Map<string, Buffer>()

type SyntheticVideoInput = {
  width: number
  height: number
  seconds: number
  color: string
  audioHz?: number
}

function videoCacheKey(input: SyntheticVideoInput): string {
  return [input.width, input.height, input.seconds, input.color, input.audioHz ?? 'none'].join(':')
}

function videoInputArgs(input: SyntheticVideoInput): string[] {
  return [
    '-y',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    `color=c=${input.color}:s=${input.width}x${input.height}:r=24:d=${input.seconds}`,
  ]
}

function videoAudioArgs(input: SyntheticVideoInput): string[] {
  if (input.audioHz === undefined) return ['-an']
  return [
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=${input.audioHz}:sample_rate=44100:duration=${input.seconds}`,
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-c:a',
    'aac',
    '-b:a',
    '96k',
    '-ar',
    '44100',
    '-ac',
    '1',
  ]
}

function videoEncodeArgs(input: SyntheticVideoInput, output: string): string[] {
  return [
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-tune',
    'stillimage',
    '-pix_fmt',
    'yuv420p',
    '-r',
    '24',
    '-t',
    String(input.seconds),
    '-movflags',
    '+faststart',
    output,
  ]
}

export function syntheticReferenceVideo(input: SyntheticVideoInput): Buffer {
  const key = videoCacheKey(input)
  const cached = VIDEO_CACHE.get(key)
  if (cached !== undefined) return cached
  const dir = mkdtempSync(join(tmpdir(), 'optisensus-jm-008-web-video-'))
  try {
    const output = join(dir, 'out.mp4')
    const args = [...videoInputArgs(input), ...videoAudioArgs(input), ...videoEncodeArgs(input, output)]
    execFileSync(process.env.OPTISENSUS_RENDER_FFMPEG ?? 'ffmpeg', args, { timeout: 60_000 })
    const bytes = readFileSync(output)
    VIDEO_CACHE.set(key, bytes)
    return bytes
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function projectJmBase(services: NarrationWebServices): string {
  return `/v1/workbench/workspaces/${encodeURIComponent(services.workspaceId)}/workbenches/jm/projects/${encodeURIComponent(services.projectId)}/jm`
}

function referenceTaskApiPath(services: NarrationWebServices, taskId: string, suffix = ''): string {
  return `${projectJmBase(services)}/tasks/${encodeURIComponent(taskId)}${suffix}`
}

async function ownerGet(services: NarrationWebServices, path: string): Promise<ApiResult> {
  return permissionApiRequest(services.apiBase, path, { cookie: services.ownerCookie })
}

export async function getReferenceStateApi(
  services: NarrationWebServices,
  taskId: string,
): Promise<Record<string, unknown>> {
  const result = await ownerGet(services, referenceTaskApiPath(services, taskId, '/references'))
  if (result.status !== 200) {
    throw new Error(`读取参考素材状态失败: ${result.status} ${result.text}`)
  }
  return { ...result.body, status: 'ok' }
}

export async function getNarrationTaskApi(
  services: NarrationWebServices,
  taskId: string,
): Promise<Record<string, unknown>> {
  const result = await ownerGet(services, referenceTaskApiPath(services, taskId))
  if (result.status !== 200) {
    throw new Error(`读取任务失败: ${result.status} ${result.text}`)
  }
  return result.body.task as Record<string, unknown>
}

export async function getNarrationPromptsApi(
  services: NarrationWebServices,
  taskId: string,
): Promise<Record<string, unknown>> {
  const result = await ownerGet(services, referenceTaskApiPath(services, taskId, '/prompts'))
  if (result.status !== 200) {
    throw new Error(`读取提示词失败: ${result.status} ${result.text}`)
  }
  return result.body
}

export function recordAt(record: unknown, key: string): Record<string, unknown> {
  const value = record as Record<string, unknown>
  const nested = value[key]
  if (nested === null || typeof nested !== 'object' || Array.isArray(nested)) {
    throw new Error(`字段 ${key} 应为对象`)
  }
  return nested as Record<string, unknown>
}

export function listAt(record: unknown, key: string): unknown[] {
  const value = (record as Record<string, unknown>)[key]
  if (!Array.isArray(value)) throw new Error(`字段 ${key} 应为数组`)
  return value
}
