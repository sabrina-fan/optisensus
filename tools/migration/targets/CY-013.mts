import { runAdapter } from '../adapter.mts'
import assert from 'node:assert/strict'
import { parseManuscriptFile, pasteManuscript } from '../../../apps/web/lib/manuscript-parse.ts'
import { docxBytes, documentXml } from '../../../apps/web/test/support/manuscript-zip-fixture.mts'
import { buildSnapshot } from '../../../apps/api/src/manuscript/snapshot.ts'
import { validateTimeline, validateSource } from '../../../apps/api/src/manuscript/source.ts'
import { buildInsertions, insertionAssetKey } from '../../../apps/api/src/manuscript/plan.ts'
import { ManuscriptError } from '../../../apps/api/src/manuscript/errors.ts'
import type { ManuscriptAssetRef } from '../../../apps/api/src/manuscript/types.ts'

type Input = { file: string; size?: number; paste?: string } & (
  | { paragraphs: string[] }
  | { text: string }
  | { text: string; heard: string; fps: number; frames: number; edit?: string; at?: number }
)
const image: ManuscriptAssetRef = {
  assetId: 'bars',
  versionId: 'bars-v1',
  kind: 'image',
  name: '色条',
  contentType: 'image/png',
  fileName: 'bars.png',
  byteSize: 64,
  sha256: 'a'.repeat(64),
}
const assets = new Map([[insertionAssetKey(image.assetId, image.versionId), image]])

function recover(code: string, paste?: string) {
  if (!['docx-unreadable', 'short-read'].includes(code)) throw new Error(code)
  if (paste === undefined) return { error: code }
  const pasted = pasteManuscript(paste)
  assert(pasted.ok)
  return { error: code, recovered: pasted.source.paragraphs }
}

function insertionFrame(atSeconds: number) {
  const { assetId, versionId } = image
  const [insertion] = buildInsertions(
    { fps: 30, frameCount: 150, durationSeconds: 5 },
    [{ assetId, versionId, atSeconds }],
    assets,
  )
  assert(insertion)
  return insertion.startFrame
}

async function parse(input: Input) {
  const bytes =
    'paragraphs' in input ? await docxBytes(documentXml(input.paragraphs)) : Buffer.from(input.text)
  const parsed = await parseManuscriptFile(bytes, input.file, input.size)
  if (!parsed.ok) return recover(parsed.error.code, input.paste)
  if (!('heard' in input)) return parsed.source.paragraphs
  try {
    const { snapshot, plan } = buildSnapshot({
      source: validateSource(parsed.source),
      timeline: validateTimeline({ fps: input.fps, frameCount: input.frames }),
      cueInputs: [{ id: 'line', fromFrame: 0, toFrame: input.frames, text: input.heard }],
      finalCues: input.edit === undefined ? [] : [{ id: 'line', text: input.edit }],
      insertionInputs:
        input.at === undefined
          ? []
          : [{ assetId: image.assetId, versionId: image.versionId, atSeconds: input.at }],
      assets,
    })
    if (input.at !== undefined)
      return plan.segments.map(({ kind, fromFrame, toFrame }) => [kind, fromFrame, toFrame])
    const [cue] = snapshot.cues
    assert(cue)
    return { auto: cue.autoText, final: cue.text, edited: cue.edited }
  } catch (error) {
    if (error instanceof ManuscriptError && error.code === 'MANUSCRIPT_INSERTION_TIME_EXCEEDED')
      return { error: error.code }
    throw error
  }
}

await runAdapter((input: Input | { atSeconds: number }) =>
  'atSeconds' in input ? insertionFrame(input.atSeconds) : parse(input),
)
