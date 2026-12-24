import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'
import { fail } from './errors.ts'

type LocalEndpoint = {
  use: string
  config?: { chromePath?: string }
}

export type HypitRuntime = {
  format: 'hypit.runtime-local@1'
  dataRoot: string
  endpoints: {
    'media.local': LocalEndpoint
    'html.local': LocalEndpoint
  }
  chromePath: string | undefined
}

export const RUNTIME_MISSING_MESSAGE =
  'build requires a Runtime; run hypit runtime init, select one with runtime use, or pass --runtime <profile>'

const ALLOWED_ENDPOINTS: Record<string, string> = {
  'media.local': '@hypit/media-local',
  'html.local': '@hypit/provider-html-local',
}

const UNSAFE_DATA_ROOT_SEGMENTS = new Set(['', '.', '..'])

function recordValue(value: unknown, message: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail('SVML_INVALID', message)
  return value as Record<string, unknown>
}

function assertAllowedUse(key: string, use: unknown): string {
  const expected = ALLOWED_ENDPOINTS[key]
  if (expected === undefined) fail('SVML_UNSUPPORTED', `仅允许本机离线端点：${key}=${String(use)}`)
  if (typeof use !== 'string') fail('SVML_UNSUPPORTED', `仅允许本机离线端点：${key}=${String(use)}`)
  if (use !== expected) fail('SVML_UNSUPPORTED', `仅允许本机离线端点：${key}=${String(use)}`)
  return use
}

function parseEndpointConfig(key: string, config: unknown): { chromePath?: string } | undefined {
  if (config === undefined) return undefined
  const record = recordValue(config, `运行时端点 ${key} 的 config 不合法`)
  const chromePath = record.chromePath
  if (chromePath === undefined) return undefined
  if (typeof chromePath !== 'string') fail('SVML_INVALID', `运行时端点 ${key} 的 chromePath 不合法`)
  return { chromePath }
}

function parseEndpoint(key: string, value: unknown): LocalEndpoint {
  const record = recordValue(value, `运行时端点 ${key} 配置不合法`)
  const use = assertAllowedUse(key, record.use)
  const config = parseEndpointConfig(key, record.config)
  return config === undefined ? { use } : { use, config }
}

function parseDataRoot(value: unknown): string {
  if (typeof value !== 'string') fail('SVML_INVALID', '运行时 dataRoot 必须是项目内相对路径')
  if (value.length === 0) fail('SVML_INVALID', '运行时 dataRoot 必须是项目内相对路径')
  if (isAbsolute(value)) fail('SVML_INVALID', '运行时 dataRoot 必须是项目内相对路径')
  if (value.split(/[\\/]/u).some((segment) => UNSAFE_DATA_ROOT_SEGMENTS.has(segment))) {
    fail('SVML_INVALID', '运行时 dataRoot 必须是项目内相对路径')
  }
  return value
}

function parseEndpoints(value: unknown): HypitRuntime['endpoints'] {
  const record = recordValue(value, '运行时缺少 endpoints')
  for (const key of Object.keys(record)) {
    if (ALLOWED_ENDPOINTS[key] === undefined) fail('SVML_UNSUPPORTED', `仅允许本机离线端点：${key}`)
  }
  const mediaRaw = record['media.local']
  const htmlRaw = record['html.local']
  if (mediaRaw === undefined || htmlRaw === undefined) {
    fail('SVML_INVALID', '运行时需要 media.local 与 html.local 端点')
  }
  return {
    'media.local': parseEndpoint('media.local', mediaRaw),
    'html.local': parseEndpoint('html.local', htmlRaw),
  }
}

export function parseRuntime(input: unknown): HypitRuntime {
  const record = recordValue(input, '运行时配置必须是对象')
  if (record.format !== 'hypit.runtime-local@1')
    fail('SVML_UNSUPPORTED', '仅支持 hypit.runtime-local@1 运行时')
  const dataRoot = parseDataRoot(record.dataRoot)
  const endpoints = parseEndpoints(record.endpoints)
  return {
    format: 'hypit.runtime-local@1',
    dataRoot,
    endpoints,
    chromePath: endpoints['html.local'].config?.chromePath,
  }
}

export function runtimePathFor(projectDir: string, explicitPath?: string): string {
  if (explicitPath === undefined) return resolve(projectDir, 'hypit.runtime.json')
  return isAbsolute(explicitPath) ? explicitPath : resolve(projectDir, explicitPath)
}

export function loadRuntime(projectDir: string, explicitPath?: string): HypitRuntime {
  const path = runtimePathFor(projectDir, explicitPath)
  const rel = relative(projectDir, path)
  if (rel.startsWith('..') || isAbsolute(rel)) fail('SVML_INVALID', '运行时配置必须位于项目目录内')
  if (!existsSync(path)) fail('CLI_ERROR', RUNTIME_MISSING_MESSAGE)
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    fail('SVML_INVALID', '运行时配置不是有效 JSON')
  }
  const runtime = parseRuntime(parsed)
  const dataRoot = resolve(projectDir, runtime.dataRoot)
  const dataRel = relative(projectDir, dataRoot)
  if (dataRel.startsWith('..') || isAbsolute(dataRel)) fail('SVML_INVALID', '运行时 dataRoot 越出项目目录')
  return runtime
}
