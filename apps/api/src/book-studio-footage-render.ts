import { mkdtemp, readFile, rename, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { StudioScene } from './books/studio-types.js'
import { BookError } from './books/errors.js'
import { captureSandboxFrames, evaluatePage, type SandboxChromium } from './render/chromium.js'
import { resolveTools } from './render/engine-support.js'
import { runSandboxCommand } from './render/process.js'
import type { SandboxJob } from './render/sandbox-types.js'
import type { SandboxScratch } from './render/scratch.js'

type Context = {
  input: {
    frames: number
    scenes: readonly StudioScene[]
    fps: number
    footage?: ReadonlyMap<string, Buffer>
  }
  chromium: SandboxChromium
  sessionId: string
  scratch: SandboxScratch
  deadline: number
  job: SandboxJob
  env: NodeJS.ProcessEnv
  framesDir: string
  preview?: number
}

async function decode(ctx: Context, dir: string, scene: StudioScene, count: number) {
  const bytes = ctx.input.footage?.get(scene.id)
  if (!bytes || !scene.footage) throw new BookError('BOOK_RENDER_FAILED', '实拍片段缺失。')
  const path = join(ctx.scratch.inputDir, 'source.mp4')
  await writeFile(path, bytes)
  const offset = ctx.preview === undefined ? 0 : ctx.preview - scene.from
  const fps = ctx.input.fps
  await runSandboxCommand({
    command: resolveTools(undefined).ffmpegPath,
    toolRole: 'ffmpeg',
    job: ctx.job,
    env: ctx.env,
    args: [
      '-y',
      '-v',
      'error',
      '-xerror',
      '-protocol_whitelist',
      'file',
      '-format_whitelist',
      'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi',
      '-threads',
      '1',
      '-ss',
      String(scene.footage.startSeconds),
      '-i',
      path,
      '-map',
      '0:v:0',
      '-an',
      '-vf',
      `fps=${fps},trim=start_frame=${offset},scale=900:1200:force_original_aspect_ratio=decrease,setsar=1`,
      '-frames:v',
      String(count),
      '-threads',
      '1',
      '-q:v',
      '3',
      '-start_number',
      '0',
      join(dir, 'shot-%05d.jpg'),
    ],
    timeoutMs: Math.max(1, ctx.deadline - Date.now()),
    label: '图书实拍逐帧解码',
    missingCode: 'RENDER_DEPENDENCY_MISSING',
    timeoutCode: 'RENDER_TIMEOUT',
    failureCode: 'RENDER_FAILED',
  })
}
async function capture(ctx: Context, dir: string, frame: number, local: number, live: boolean) {
  const { chromium, sessionId, deadline } = ctx
  if (live) {
    const jpeg = await readFile(join(dir, 'shot-' + String(local).padStart(5, '0') + '.jpg'))
    await evaluatePage(
      chromium,
      sessionId,
      `(async()=>{const img=new Image();img.src="data:image/jpeg;base64,${jpeg.toString('base64')}";await img.decode();window.liveFrame=img})()`,
      deadline,
    )
  }
  await captureSandboxFrames(chromium, sessionId, {
    framesDir: dir,
    count: 1,
    renderFunction: `(()=>renderBookFrame(${frame}))`,
    deadline,
  })
  const index = ctx.preview === undefined ? frame : 0
  await rename(
    join(dir, 'frame-00000.jpg'),
    join(ctx.framesDir, 'frame-' + String(index).padStart(5, '0') + '.jpg'),
  )
}

function capturePages(ctx: Context) {
  const { chromium, sessionId, framesDir, deadline, preview, input } = ctx
  return captureSandboxFrames(chromium, sessionId, {
    framesDir,
    deadline,
    count: preview === undefined ? input.frames : 1,
    renderFunction: preview === undefined ? 'renderBookFrame' : `(()=>renderBookFrame(${preview}))`,
  })
}

export async function captureBookFrames(ctx: Context) {
  if (!ctx.input.footage?.size) return capturePages(ctx)
  for (const scene of ctx.input.scenes) {
    const start = ctx.preview ?? scene.from
    if (start < scene.from || start >= scene.to) continue
    const count = ctx.preview === undefined ? scene.to - scene.from : 1
    const dir = await mkdtemp(join(ctx.scratch.workDir, 'footage-'))
    try {
      if (scene.footage) await decode(ctx, dir, scene, count)
      for (let i = 0; i < count; i++) await capture(ctx, dir, start + i, i, !!scene.footage)
    } finally {
      await rm(dir, { force: true, recursive: true })
    }
  }
}
