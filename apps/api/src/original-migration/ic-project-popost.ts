import { isUniqueViolation } from '../delivery-failures.js'
import { randomUUID } from 'node:crypto'
import { parseCreateProjectBody } from '../popost/policy.ts'
import { buildSnapshot, projectRequestHash, snapshotDigestOf } from '../popost/snapshot.ts'
import type { PopostOwnerScope } from '../popost/types.ts'
import type { PopostStore } from '../popost/store.ts'
import { target } from './adapter-util.ts'
import { recordArray, type JsonRecord } from './util.ts'

export type ProjectStore = Pick<
  PopostStore,
  'createProjectWithVersion' | 'findProjectByRequestKey' | 'findVersion'
>

function inputFor(name: string, requestKey: string, canvas: JsonRecord, graphic: boolean) {
  const dims = new Map([
    ['4:5', [864, 1080]],
    ['16:9', [1280, 720]],
    ['9:16', [720, 1280]],
  ]).get(String(canvas.ratio))
  if (!dims) return null
  const scenes = recordArray(canvas.scenes).map(({ heading, body, seconds, narration }) => ({
    heading,
    body,
    seconds,
    narration: typeof narration === 'string' ? narration : null,
    visualVersionId: null,
    audioVersionId: null,
  }))
  try {
    return parseCreateProjectBody({
      name,
      requestKey,
      spec: {
        format: graphic ? 'graphic' : 'video',
        width: dims[0],
        height: dims[1],
        fps: 30,
        style: 'dissolve',
        fontFamily: 'Noto Sans CJK SC',
        script: typeof canvas.script === 'string' ? canvas.script : null,
        voice: { enabled: false, voice: null, profileKey: null, parameters: {} },
        scenes,
      },
    })
  } catch {
    return null
  }
}

export async function savePopost(
  store: ProjectStore,
  scope: PopostOwnerScope,
  input: { name: string; canvas: JsonRecord; graphic: boolean; requestKey: string; now: Date },
) {
  const parsed = inputFor(input.name, input.requestKey, input.canvas, input.graphic)
  if (!parsed) return null
  const { requestKey, name, spec } = parsed
  const snapshot = buildSnapshot(name, spec)
  const snapshotDigest = snapshotDigestOf(snapshot)
  const requestHash = projectRequestHash({ name, snapshotDigest })
  const createdAt = input.now.toISOString()
  const base = { name, scope, createdAt, createdByUserId: scope.ownerUserId }
  const id = 'pp_' + randomUUID()
  const find = () => store.findProjectByRequestKey(scope, requestKey)
  let row = await find()
  if (!row) {
    try {
      await store.createProjectWithVersion(
        { ...base, id, requestKey, requestHash, latestVersion: 1, updatedAt: createdAt },
        { ...base, id: 'ppv_' + randomUUID(), popostId: id, version: 1, snapshot, snapshotDigest },
      )
    } catch (error) {
      if (!isUniqueViolation(error)) throw error
    }
    row = await find()
  }
  if (!row) throw new Error('IC_PROJECT_READBACK')
  if (row.requestHash !== requestHash) throw new Error('IC_PROJECT_CONFLICT')
  await verifyVersion(store, scope, row.id, snapshotDigest)
  return target('popost_project', row.id, row.id === id ? 'created' : 'reused', 'retained')
}

async function verifyVersion(store: ProjectStore, scope: PopostOwnerScope, id: string, digest: string) {
  const first = await store.findVersion(scope, id, 1)
  if (!first || first.snapshotDigest !== digest || snapshotDigestOf(first.snapshot) !== digest)
    throw new Error('IC_PROJECT_READBACK')
}
