import { runAdapter } from '../adapter.mts'
import { resumePlanFor, type EditApprovalStage } from '../../../apps/api/src/edit-approval/index.ts'
import {
  historyMatchesQuery,
  historyDigestMatches,
  historyAccessState,
  historyRetentionExpiry,
  historyIsRestorable,
} from '../../../apps/api/src/project-history/rules.ts'

type Input =
  | { stage: EditApprovalStage; target: EditApprovalStage }
  | { version: number; digest: string }
  | { now: string; deleted: boolean }

await runAdapter((input: Input) => {
  if ('stage' in input) return resumePlanFor(input.stage, input.target)
  if ('version' in input) {
    const common = { title: 'pace', fileName: 'pace.mp4', styleName: '路线', category: '样片', byteSize: 512 }
    const versions = [
      { ...common, versionNo: 1, sha256: 'a'.repeat(64) },
      { ...common, versionNo: 2, sha256: 'c'.repeat(64) },
    ]
    const found = versions.filter((entry) => historyMatchesQuery(entry, 'pace', input.version))
    const original = found[0]
    if (!original) return { versions: [] }
    return {
      versions: found.map((v) => v.versionNo),
      matches: historyDigestMatches(original, { sha256: input.digest.repeat(64), byteSize: 512 }),
    }
  }
  const now = new Date(input.now)
  const deletedAt = input.deleted ? '2026-01-01T00:00:00Z' : null
  const expiry = deletedAt && historyRetentionExpiry(deletedAt)
  const entry = { deletedAt, expiresAt: expiry, purgedAt: null }
  const grant = { expiresAt: '2026-01-01T00:01:00Z', revokedAt: null }
  return {
    expiry,
    restorable: historyIsRestorable(entry, now),
    access: historyAccessState(grant, entry, now),
  }
})
