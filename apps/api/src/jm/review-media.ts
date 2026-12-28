import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { accessFail } from '../access-policy.js'
import type { PlatformAssetsClient, PlatformCaller } from '../platform-assets.client.js'
import { readBoundedResponse } from '../platform-upload.ts'
import { resolveTools } from '../render/engine-support.js'
import { buildSandboxEnv } from '../render/sandbox-policy.js'
import { runSandboxCommand } from '../render/process.js'
import { createSandboxJob } from '../render/sandbox-runtime.js'
import { cleanupSandboxScratch, createSandboxScratch } from '../render/scratch.js'
import type { SandboxJob } from '../render/sandbox-types.js'
import { JmError } from './errors.js'

class JmMediaDecodeError extends Error {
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

function invalidGrantResponse(): never {
  return accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
}

function platformUnavailable(): never {
  return accessFail('PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试', 503, 'platform_unavailable')
}

async function fetchGrantResponse(
  grant: { url: string; method: string; versionId: string },
  expectedVersionId: string,
): Promise<Response> {
  if (grant.method !== 'GET' || grant.versionId !== expectedVersionId) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_grant_mismatch')
  }
  let response: Response
  try {
    response = await fetch(grantUrlOf(grant.url), {
      method: 'GET',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    })
  } catch {
    platformUnavailable()
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    invalidGrantResponse()
  }
  return response
}

async function fetchGrantBytes(
  grant: { url: string; method: string; versionId: string },
  expected: { sha256: string; byteSize: number },
  expectedVersionId: string,
): Promise<Buffer> {
  const response = await fetchGrantResponse(grant, expectedVersionId)
  const declared = response.headers.get('content-length')
  if (declared !== null && Number(declared) > expected.byteSize) {
    await response.body?.cancel().catch(() => undefined)
    invalidGrantResponse()
  }
  const read = await readBoundedResponse(response, expected.byteSize)
  if (!read.ok) {
    if (read.reason === 'too_large') invalidGrantResponse()
    platformUnavailable()
  }
  const bytes = read.bytes
  if (bytes.length !== expected.byteSize) invalidGrantResponse()
  const digest = createHash('sha256').update(bytes).digest('hex')
  if (digest !== expected.sha256) invalidGrantResponse()
  return bytes
}

type ReviewSandbox = {
  inputPath: string
  env: NodeJS.ProcessEnv
  ffmpeg: string
  job: SandboxJob
}

async function withSandbox<T>(bytes: Buffer, operation: (sandbox: ReviewSandbox) => Promise<T>): Promise<T> {
  const scratch = await createSandboxScratch()
  try {
    const job = createSandboxJob(scratch)
    const tools = resolveTools(undefined)
    const inputPath = join(scratch.inputDir, 'input.mp4')
    await writeFile(inputPath, bytes)
    const env = buildSandboxEnv({
      tmpDir: scratch.tmpDir,
      homeDir: scratch.homeDir,
      configDir: scratch.configDir,
      cacheDir: scratch.cacheDir,
    })
    return await operation({ inputPath, env, ffmpeg: tools.ffmpegPath, job })
  } finally {
    await cleanupSandboxScratch(scratch).catch(() => undefined)
  }
}

export async function validateDecodableClip(bytes: Buffer): Promise<void> {
  try {
    await withSandbox(bytes, (sandbox) =>
      runSandboxCommand({
        command: sandbox.ffmpeg,
        toolRole: 'ffmpeg',
        job: sandbox.job,
        args: [
          '-v',
          'error',
          '-nostdin',
          '-protocol_whitelist',
          'file',
          '-i',
          sandbox.inputPath,
          '-f',
          'null',
          '-',
        ],
        env: sandbox.env,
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
    stdout = await withSandbox(bytes, async (sandbox) => {
      const args = [
        '-v',
        'error',
        '-nostdin',
        '-protocol_whitelist',
        'file',
        '-i',
        sandbox.inputPath,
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
        command: sandbox.ffmpeg,
        toolRole: 'ffmpeg',
        job: sandbox.job,
        args,
        env: sandbox.env,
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

async function transferGrant(platform: PlatformAssetsClient, caller: PlatformCaller, versionId: string) {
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
  return grant
}

// 对标视频可能很大。分块核验后交给沙箱写入，完整性检查通过前不探测。
export async function* downloadVersionStream(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  versionId: string,
  expected: { sha256: string; byteSize: number },
): AsyncGenerator<Uint8Array> {
  const grant = await transferGrant(platform, caller, versionId)
  const response = await fetchGrantResponse(grant, versionId)
  if (!response.body) invalidGrantResponse()
  const digest = createHash('sha256')
  let size = 0
  const reader = response.body.getReader()
  try {
    while (true) {
      const chunk = await reader.read().catch(platformUnavailable)
      if (chunk.done) break
      size += chunk.value.byteLength
      if (size > expected.byteSize) invalidGrantResponse()
      digest.update(chunk.value)
      yield chunk.value
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  if (size !== expected.byteSize || digest.digest('hex') !== expected.sha256) invalidGrantResponse()
}

export async function downloadVersionBytes(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  versionId: string,
  expected: { sha256: string; byteSize: number },
): Promise<Buffer> {
  const grant = await transferGrant(platform, caller, versionId)
  return fetchGrantBytes(grant, expected, versionId)
}
