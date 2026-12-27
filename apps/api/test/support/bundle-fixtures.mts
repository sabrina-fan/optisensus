import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function hashBundle(data: Buffer | string) {
  return createHash('sha256').update(data).digest('hex')
}

export function bundleFixture() {
  const root = mkdtempSync(join(tmpdir(), 'bundle-synthetic-'))
  for (const name of ['manifests', 'objects']) mkdirSync(join(root, name), { mode: 0o700 })
  function asset(bytes: Buffer, key = 'cover', visibility = 'shared', contentType = 'image/png') {
    const sha256 = hashBundle(bytes)
    writeFileSync(join(root, 'objects', sha256), bytes)
    return { key, visibility, sha256, contentType, bytes: bytes.length }
  }
  function release(items: unknown[], version = 1, targetUserId?: string, source = 'ic') {
    const json = JSON.stringify({
      source,
      sourceSha256: hashBundle('synthetic-' + source),
      version,
      targetUserId,
      items,
    })
    const id = hashBundle(json)
    writeFileSync(join(root, 'manifests', id + '.json'), json)
    return id
  }
  return { root, asset, release, close: () => rmSync(root, { recursive: true, force: true }) }
}

export function bundleItem(key: string, media: unknown[] = [], visibility = 'shared') {
  return {
    key,
    kind: 'example',
    sources: [hashBundle('source-' + key)],
    title: '公开案例 ' + key,
    visibility,
    payload: { prompt: '保留原有镜头', shots: [1, 2] },
    media,
  }
}
export const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yXZkAAAAASUVORK5CYII=',
  'base64',
)
