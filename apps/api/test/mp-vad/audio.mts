import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { sha256Hex } from '../../src/popost/canonical.ts'
import type { DubMediaInput } from '../../src/popost/dub-media.ts'
import { resolveTools } from '../../src/render/engine-support.ts'
import { buildSandboxEnv } from '../../src/render/sandbox-policy.ts'
import { createSandboxJob } from '../../src/render/sandbox-runtime.ts'
import { cleanupSandboxScratch, createSandboxScratch } from '../../src/render/scratch.ts'

export function decode(input: DubMediaInput, path: string) {
  const pcm = execFileSync(
    input.ctx.deps.ffmpegPath,
    ['-v', 'error', '-i', path, '-ac', '1', '-f', 's16le', '-'],
    { timeout: 8000 },
  )
  return new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2)
}

export function gain(original: Int16Array, mixed: Int16Array, from: number, to: number, expected: number) {
  let error = 0
  let peak = 0
  for (let i = from * 48; i < to * 48; i++) {
    peak = Math.max(peak, Math.abs(original[i]!))
    error = Math.max(error, Math.abs(original[i]! * expected - mixed[i]!))
  }
  assert.ok(peak > 100)
  assert.ok(error <= 2, `${from}–${to} ms × ${expected}, max PCM error ${error}`)
}

async function synthesizeReference(ffmpegPath: string, workDir: string, filter: string) {
  const source = join(workDir, 'source.wav')
  execFileSync(
    ffmpegPath,
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      filter,
      '-ar',
      '48000',
      '-ac',
      '2',
      '-t',
      '6',
      '-c:a',
      'pcm_s16le',
      source,
    ],
    { timeout: 8000 },
  )
  const bytes = await readFile(source)
  const timestamp = '2026-01-01T00:00:00Z'
  const version = {
    versionId: 'source',
    status: 'ready',
    contentType: 'audio/wav',
    fileName: 'source.wav',
    byteSize: bytes.length,
    sha256: sha256Hex(bytes),
    retentionClass: 'test',
    createdAt: timestamp,
    retentionUntil: '2026-01-03T00:00:00Z',
    graceUntil: '2026-01-02T00:00:00Z',
  }
  return { path: source, version }
}

export async function audioCase(t: TestContext, filter: string) {
  const scratch = await createSandboxScratch()
  t.after(() => cleanupSandboxScratch(scratch))
  const { workDir, tmpDir, homeDir, configDir, cacheDir } = scratch
  const deps = resolveTools(undefined)
  const reference = await synthesizeReference(deps.ffmpegPath, workDir, filter)
  const input: DubMediaInput = {
    ctx: {
      deps,
      env: buildSandboxEnv({ tmpDir, homeDir, configDir, cacheDir }),
      deadline: Date.now() + 30000,
      job: createSandboxJob(scratch),
    },
    reference,
    workDir,
    assetsDir: workDir,
    caller: { ownerNamespace: 'owner', actorId: 'user' },
    scope: {
      userId: 'user',
      ownerNamespace: 'owner',
      workspaceId: 'workspace',
      projectId: 'project',
      workbench: 'ic',
      role: 'member',
      canWrite: true,
    },
    platform: { downloadInput: () => assert.fail() } as unknown as DubMediaInput['platform'],
    speech: { dubGateway: () => assert.fail() } as unknown as DubMediaInput['speech'],
    spec: {
      format: 'video',
      width: 160,
      height: 90,
      fps: 30,
      style: 'signal',
      fontFamily: 'demo',
      script: null,
      voice: { enabled: false, voice: null, profileKey: null, parameters: {} },
      scenes: [
        {
          seconds: 6,
          audioVersionId: 'record',
          heading: '',
          body: '',
          narration: null,
          visualVersionId: null,
        },
      ],
    },
  }
  const { path: source, version } = reference
  return { input, source, original: decode(input, source), version }
}
