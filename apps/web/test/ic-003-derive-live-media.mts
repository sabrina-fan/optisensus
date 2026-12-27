import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildZip } from '../../api/test/support/imports-zip-builder.mts'
import { ffmpegPathForTests } from '../../api/test/support/hypit-fixtures.mts'

export function digest(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex')
}

export function footage() {
  const dir = mkdtempSync(join(tmpdir(), 'ic-derive-live-'))
  function render(args: string[], name: string) {
    execFileSync(ffmpegPathForTests(), ['-nostdin', '-v', 'error', ...args, name], {
      cwd: dir,
      timeout: 15000,
    })
    return readFileSync(join(dir, name))
  }
  try {
    const mp4 = [
      '-c:v',
      'libx264',
      '-threads',
      '1',
      '-bf',
      '0',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '14',
      '-c:a',
      'aac',
      '-movflags',
      '+faststart',
    ]
    const original = render(
      [
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=384x216:rate=30:duration=2',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=523:duration=2:sample_rate=48000',
        ...mp4,
      ],
      'source.mp4',
    )
    const video = render(['-i', 'source.mp4', '-ss', '0.5', '-t', '1', ...mp4], 'cut.mp4')
    const track = render(['-i', 'source.mp4', '-vn', '-t', '2', '-c:a', 'pcm_s16le'], 'track.wav')
    const audio = render(['-i', 'track.wav', '-ss', '0.5', '-t', '1'], 'slice.wav')
    return { original, video, track, audio }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export function archive(original: Buffer) {
  const file = {
    storageKey: 'video:original',
    mimeType: 'video/mp4',
    bytes: original.length,
    path: 'projects/live/files/scene.mp4',
  }
  const node = {
    id: 'scene',
    title: '彩条与正弦音',
    type: 'video',
    position: { x: 110, y: 150 },
    width: 340,
    height: 245,
    metadata: { storageKey: file.storageKey, mimeType: file.mimeType, bytes: file.bytes, status: 'success' },
  }
  const project = {
    id: 'live',
    createdAt: '2026-12-27T00:00:00.000Z',
    updatedAt: '2026-12-27T00:00:00.000Z',
    title: '画布剪辑验收',
    nodes: [node],
    connections: [],
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'lines',
  }
  const manifest = { app: 'infinite-canvas', version: 3, projects: [{ project, files: [file] }] }
  return buildZip([
    { name: 'projects.json', data: JSON.stringify(manifest) },
    { name: file.path, data: original },
  ])
}

export function decoded(bytes: Buffer, kind: 'video' | 'audio') {
  const args =
    kind === 'video'
      ? ['-an', '-vf', 'scale=48:27', '-pix_fmt', 'gray', '-f', 'rawvideo']
      : ['-vn', '-ac', '1', '-ar', '48000', '-f', 's16le']
  return execFileSync(ffmpegPathForTests(), ['-nostdin', '-v', 'error', '-i', 'pipe:0', ...args, 'pipe:1'], {
    input: bytes,
    timeout: 10000,
  })
}
