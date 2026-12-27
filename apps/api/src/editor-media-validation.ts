import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { accessFail } from './access-policy.js'
import { resolveTools } from './render/engine-support.js'
import { isRenderError } from './render/errors.js'
import { runSandboxCommand } from './render/process.js'
import { buildSandboxEnv } from './render/sandbox-policy.js'
import { createSandboxJob } from './render/sandbox-runtime.js'
import { cleanupSandboxScratch, createSandboxScratch } from './render/scratch.js'

// 固定解封装器，禁止将伪装的播放列表或其他间接引用当成工程输入。
const demuxers = new Map([
  ['video/webm', 'matroska'],
  ['video/x-matroska', 'matroska'],
  ['video/mp4', 'mov'],
  ['video/quicktime', 'mov'],
  ['video/x-m4v', 'mov'],
  ['image/jpeg', 'jpeg_pipe'],
  ['image/png', 'png_pipe'],
  ['image/webp', 'webp_pipe'],
  ['image/gif', 'gif'],
])

export async function decodableEditorMedia(contentType: string, bytes: Buffer): Promise<boolean> {
  const format = demuxers.get(contentType.toLowerCase())
  if (!format) return false
  const scratch = await createSandboxScratch()
  try {
    const path = join(scratch.inputDir, 'media')
    await writeFile(path, bytes, { mode: 0o444 })
    const result = await runSandboxCommand({
      job: createSandboxJob(scratch),
      command: resolveTools(undefined).ffmpegPath,
      toolRole: 'ffmpeg',
      env: buildSandboxEnv(scratch),
      // V 排除封面流，空输出、解码错误及截断均不能仅凭容器头通过。
      args: [
        '-nostdin',
        '-v',
        'error',
        '-xerror',
        '-abort_on',
        'empty_output',
        '-protocol_whitelist',
        'file',
        '-threads',
        '1',
        '-f',
        format,
        '-i',
        path,
        '-map',
        '0:V:0',
        '-an',
        '-f',
        'null',
        '-',
      ],
      label: '工程素材解码核对',
      timeoutMs: 30000,
      maxOutputBytes: 65536,
      failureCode: 'RENDER_INPUT_MISMATCH',
    })
    return !result.stderr.trim()
  } catch (error) {
    if (isRenderError(error) && error.code === 'RENDER_INPUT_MISMATCH') return false
    if (isRenderError(error))
      accessFail(
        'PLATFORM_UNAVAILABLE',
        '素材校验暂不可用，请稍后重试。',
        503,
        'editor_media_check_unavailable',
      )
    throw error
  } finally {
    await cleanupSandboxScratch(scratch)
  }
}
