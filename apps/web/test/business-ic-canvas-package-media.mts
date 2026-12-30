import { createHash } from 'node:crypto'
import { expect } from '@playwright/test'
import { validPackage } from '../lib/ic/canvas/canvas-package-format.ts'
import { encodePcm16Wav } from '../lib/ic/media/wav.ts'
import { readZipEntry } from '../lib/zip-reader.ts'
import { buildZip } from './support/manuscript-zip-fixture.mts'

const stamp = '2026-12-29T12:00:00.000Z'
const titles = ['片头旁白', '片头剪辑', '片尾旁白', '片尾剪辑']

function digest(data: Uint8Array) {
  return createHash('sha256').update(data).digest('hex')
}

function voice(seed: number, index: number) {
  const frames = new Float32Array(16000 + 137 * seed + 240 * index)
  frames[0] = 0.1
  frames[frames.length - 1] = -0.1
  return new Uint8Array(encodePcm16Wav(frames, 16000))
}

function tracks(seed: number) {
  return titles.map((title, index) => {
    const path = 'files/track-' + index + '.wav'
    const data = voice(seed, index)
    const file = {
      path,
      mimeType: 'audio/wav',
      storageKey: 'audio:' + index,
      bytes: data.length,
      sha256: digest(data),
    }
    const { storageKey, bytes, mimeType } = file
    const node = {
      id: 'track-' + index,
      type: 'audio',
      title,
      width: 290,
      height: 138,
      position: { x: 80 + (index % 2) * 408, y: 125 + Math.floor(index / 2) * 250 },
      metadata: {
        storageKey,
        bytes,
        mimeType,
        status: 'success',
        ...(index === 0 ? { groupId: 'group' } : {}),
      },
    }
    return { file, node, entry: { name: path, data } }
  })
}

export async function voiceArchive(seed: number) {
  const media = tracks(seed)
  const group = {
    id: 'group',
    type: 'group',
    title: '片头',
    position: { x: 44, y: 75 },
    width: 368,
    height: 244,
    metadata: {},
  }
  const text = {
    id: 'note',
    type: 'text',
    title: '片头备注',
    position: { x: 840, y: 125 },
    width: 230,
    height: 150,
    metadata: { text: '请保留片头和片尾', groupId: 'group' },
  }
  const project = {
    id: 'voice-' + seed,
    title: '合成配音 ' + seed,
    createdAt: stamp,
    updatedAt: stamp,
    nodes: [...media.map((item) => item.node), text, group],
    connections: [0, 2].map((index) => ({
      id: 'link-' + index,
      fromNodeId: 'track-' + index,
      toNodeId: 'track-' + (index + 1),
      referenceOrder: 0,
    })),
  }
  const files = media.map((item) => item.file)
  const manifest = { app: 'infinite-canvas', version: 3, exportedAt: stamp, projects: [{ project, files }] }
  const bytes = await buildZip([
    { name: 'projects.json', data: Buffer.from(JSON.stringify(manifest)) },
    ...media.map((item) => item.entry),
  ])
  return {
    bytes: Buffer.from(bytes),
    digests: Object.fromEntries(files.map((file) => [file.storageKey, file.sha256])),
  }
}

export async function checkZip(bytes: Buffer, ids: string[], expected: Record<string, string>[]) {
  const raw = await readZipEntry(bytes, 'projects.json', 1024 * 1024)
  const manifest: unknown = JSON.parse(new TextDecoder().decode(raw))
  if (!validPackage(manifest)) throw Error('画布清单损坏')
  expect(manifest).toMatchObject({ app: 'infinite-canvas', version: 3 })
  expect(manifest.projects.map((item) => item.project.id)).toEqual(ids)
  const paths = new Set<string>()
  for (const [index, item] of manifest.projects.entries()) {
    expect(item.project.nodes).toHaveLength(6)
    expect(item.project.connections).toHaveLength(2)
    expect(item.files).toHaveLength(4)
    for (const file of item.files) {
      paths.add(file.path)
      const data = await readZipEntry(bytes, file.path, 1024 * 1024)
      expect(data?.length).toBe(file.bytes)
      expect(digest(data!)).toBe(expected[index]![file.storageKey])
      expect(file.sha256).toBe(expected[index]![file.storageKey])
    }
  }
  expect(paths.size).toBe(8)
}
