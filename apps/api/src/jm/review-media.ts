import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { accessFail } from '../access-policy.js'
import type { PlatformAssetsClient, PlatformCaller } from '../platform-assets.client.js'
import { resolveTools } from '../render/engine-support.js'
import { buildSandboxEnv } from '../render/sandbox-policy.js'
import { runSandboxCommand } from '../render/process.js'
import { JmError } from './errors.js'

export class JmMediaDecodeError extends Error {
  override readonly name = 'JmMediaDecodeError'
}

const COMMAND_TIMEOUT_MS = 60_000
const VALIDATE_TIMEOUT_MS = 30_000
const MAX_DECODE_BYTES = 512 * 1024 * 1024

function grantUrlOf(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_grant_mismatch')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_grant_mismatch')
  }
  return url
}

export async function fetchGrantBytes(
  grant: { url: string; method: string; versionId: string },
  expected: { sha256: string; byteSize: number },
  expectedVersionId: string,
): Promise<Buffer> {
  if (grant.method !== 'GET' || grant.versionId !== expectedVersionId) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_grant_mismatch')
  }
  const url = grantUrlOf(grant.url)
  let response: Response
  try {
    response = await fetch(url, {
      method: 'GET',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    })
  } catch {
    accessFail('PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试', 503, 'platform_unavailable')
  }
  if (!response.ok) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
  }
  const declared = response.headers.get('content-length')
  if (declared !== null && Number(declared) > expected.byteSize) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
  }
  let bytes: Buffer
  try {
    bytes = Buffer.from(await response.arrayBuffer())
  } catch {
    accessFail('PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试', 503, 'platform_unavailable')
  }
  if (bytes.length !== expected.byteSize) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
  }
  const digest = createHash('sha256').update(bytes).digest('hex')
  if (digest !== expected.sha256) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
  }
  return bytes
}

async function withSandbox<T>(
  bytes: Buffer,
  operation: (inputPath: string, env: NodeJS.ProcessEnv, ffmpeg: string) => Promise<T>,
): Promise<T> {
  const root = await mkdtemp(join(tmpdir(), 'optisensus-jm-review-'))
  try {
    const paths = {
      tmpDir: join(root, 'tmp'),
      homeDir: join(root, 'home'),
      configDir: join(root, 'config'),
      cacheDir: join(root, 'cache'),
    }
    await Promise.all(Object.values(paths).map((path) => mkdir(path, { recursive: true })))
    const inputPath = join(paths.tmpDir, 'input.mp4')
    await writeFile(inputPath, bytes)
    const tools = resolveTools(undefined)
    return await operation(inputPath, buildSandboxEnv(paths), tools.ffmpegPath)
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
  }
}

export async function validateDecodableClip(bytes: Buffer): Promise<void> {
  try {
    await withSandbox(bytes, (inputPath, env, ffmpeg) =>
      runSandboxCommand({
        command: ffmpeg,
        args: ['-v', 'error', '-nostdin', '-protocol_whitelist', 'file', '-i', inputPath, '-f', 'null', '-'],
        env,
        timeoutMs: VALIDATE_TIMEOUT_MS,
        label: '片段视频解码校验',
        maxOutputBytes: 1024 * 1024,
      }),
    )
  } catch {
    throw new JmError(
      'JM_SEGMENT_MEDIA_INVALID',
      '导入的视频无法正常解码，请确认包含人声',
      'invalid_jm_input',
    )
  }
}

export async function decodePcm(
  bytes: Buffer,
  options: { kind: 'clip' | 'voice'; maxSeconds?: number },
): Promise<Float32Array> {
  const unreadable = options.kind === 'clip' ? '无法读取生成视频的人声' : '无法读取音色参考音频'
  const missing = options.kind === 'clip' ? '生成视频没有音轨' : '音色参考音频没有音轨'
  let stdout: Buffer
  try {
    stdout = await withSandbox(bytes, async (inputPath, env, ffmpeg) => {
      const args = [
        '-v',
        'error',
        '-nostdin',
        '-protocol_whitelist',
        'file',
        '-i',
        inputPath,
        ...(options.maxSeconds === undefined ? [] : ['-t', String(options.maxSeconds)]),
        '-vn',
        '-ac',
        '1',
        '-ar',
        '16000',
        '-f',
        'f32le',
        '-',
      ]
      const result = await runSandboxCommand({
        command: ffmpeg,
        args,
        env,
        timeoutMs: COMMAND_TIMEOUT_MS,
        label: options.kind === 'clip' ? '片段人声解码' : '音色参考解码',
        maxOutputBytes: MAX_DECODE_BYTES,
      })
      return result.stdout
    })
  } catch {
    throw new JmMediaDecodeError(unreadable)
  }
  if (stdout.length === 0) throw new JmMediaDecodeError(missing)
  const samples = Math.floor(stdout.length / 4)
  const audio = new Float32Array(samples)
  const view = new DataView(stdout.buffer, stdout.byteOffset, samples * 4)
  for (let index = 0; index < samples; index += 1) {
    audio[index] = view.getFloat32(index * 4, true)
  }
  return audio
}

export async function downloadVersionBytes(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  versionId: string,
  expected: { sha256: string; byteSize: number },
): Promise<Buffer> {
  const grant = await platform.issueReadGrant(caller, versionId, 'transfer')
  if (
    grant.versionId !== versionId ||
    grant.purpose !== 'transfer' ||
    grant.method !== 'GET' ||
    grant.url.length === 0 ||
    !Number.isFinite(Date.parse(grant.expiresAt))
  ) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_grant_mismatch')
  }
  return fetchGrantBytes(grant, expected, versionId)
}
