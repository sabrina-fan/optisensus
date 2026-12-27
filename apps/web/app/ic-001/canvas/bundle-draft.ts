import type { BundleResource } from '../../../lib/bundles.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import type { PopostSpec } from '../../../lib/popost-types.ts'
function invalid(): never {
  throw new Error('资料缺少可编辑的镜头或文案。')
}
function scene(value: unknown) {
  const s = asRecord(value)
  if (!s || typeof s.heading !== 'string' || typeof s.body !== 'string' || typeof s.seconds !== 'number')
    invalid()
  return {
    heading: s.heading,
    body: s.body,
    seconds: s.seconds,
    narration: typeof s.narration === 'string' ? s.narration : null,
    visualVersionId: null,
    audioVersionId: null,
  }
}
export function specOf(row: BundleResource): PopostSpec {
  const doc = asRecord(asRecord(row.payload.documents)?.['canvas.json'])
  if (!doc || !Array.isArray(doc.scenes)) invalid()
  const dims =
    doc.ratio === '4:5'
      ? [864, 1080]
      : doc.ratio === '16:9'
        ? [1280, 720]
        : doc.ratio === '9:16'
          ? [720, 1280]
          : invalid()
  return {
    format: row.kind === 'ic-pages' ? 'graphic' : 'video',
    width: dims[0]!,
    height: dims[1]!,
    fps: 30,
    style: 'dissolve',
    fontFamily: 'Noto Sans CJK SC',
    script: typeof doc.script === 'string' ? doc.script : null,
    voice: { enabled: false, voice: null, profileKey: null, parameters: {} },
    scenes: doc.scenes.map(scene),
  }
}

export function script(value: unknown) {
  const s = asRecord(value)
  if (
    !s ||
    typeof s.text !== 'string' ||
    typeof s.seconds !== 'number' ||
    (s.ratio !== '9:16' && s.ratio !== '16:9')
  )
    invalid()
  return { text: s.text, setting: { ratio: s.ratio, seconds: s.seconds } as const }
}
