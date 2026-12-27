import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { probeMedia } from '../hypit/media-probe.js'
import { boundaries } from '../hypit/media-boundaries.js'
import { resolveTools } from '../render/engine-support.js'
import { buildSandboxEnv } from '../render/sandbox-policy.js'
import { cleanupSandboxScratch, createSandboxScratch } from '../render/scratch.js'
import { createSandboxJob } from '../render/sandbox-runtime.js'
import type { MediaRequest, Outcome, Source } from './media-action.js'
import { deniedMedia, invalidMedia } from './media.js'

export async function inspect(req: MediaRequest, source: Source): Promise<Outcome> {
  const { scope, services, args } = req
  if (args.action !== 'probe' && args.action !== 'boundaries') return invalidMedia()
  const caller = services.platform.callerOf(scope)
  const { bytes, version } = await services.platform.downloadInput(
    caller,
    source.versionId,
    'POPOST_MEDIA_INVALID',
  )
  if (version.sha256 !== source.sha256 || bytes.length !== source.byteSize) deniedMedia()
  const scratch = await createSandboxScratch()
  try {
    const path = join(scratch.workDir, 'input.mp4')
    await writeFile(path, bytes, { flag: 'wx' })
    const deps = {
      ...resolveTools(undefined),
      timeoutMs: 30000,
      sandbox: { job: createSandboxJob(scratch), env: buildSandboxEnv(scratch) },
    }
    if (args.action === 'probe') {
      const info = await probeMedia(path, deps)
      if (!info.ok) return { status: 'failed', code: info.diagnostic.code }
      const { duration, width, height, frameRate, hasVideo, hasAudio } = info
      return { status: 'succeeded', duration, width, height, frameRate, hasVideo, hasAudio }
    }
    const cuts = await boundaries(path, args, deps)
    if (!cuts.ok) return { status: 'failed', code: cuts.diagnostic.code }
    return {
      status: 'succeeded',
      sampleRate: cuts.sampleRate,
      threshold: cuts.threshold,
      candidates: cuts.candidates,
    }
  } finally {
    await cleanupSandboxScratch(scratch)
  }
}
