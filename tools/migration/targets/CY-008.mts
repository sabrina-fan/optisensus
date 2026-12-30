import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { runAdapter } from '../adapter.mts'
import {
  fetchProjectHistoryFullText,
  projectHistoryBasePath,
} from '../../../apps/web/lib/project-history-client.ts'
import { resumePlanFor, type EditApprovalStage } from '../../../apps/api/src/edit-approval/index.ts'
import {
  historyMatchesQuery,
  historyDigestMatches,
  historyAccessState,
  historyRetentionExpiry,
  historyIsRestorable,
} from '../../../apps/api/src/project-history/rules.ts'

const { taskChange, visibility } = await import('../../../apps/api/src/project-history-tasks.ts')
const { ProjectHistoryError } = await import('../../../apps/api/src/project-history/errors.ts')

type Reopen = 'current' | 'staleTime' | 'staleVersion' | 'unconfirmed'

function reopenTask(mode: Reopen) {
  const scope = {
    workspaceId: 'studio',
    userId: 'author',
    ownerNamespace: 'synthetic',
    projectId: 'sample',
    workbench: 'cy' as const,
    role: 'member' as const,
    canWrite: true,
  }
  const row = { version: 7, updatedAt: new Date('2026-01-01T00:00:00Z'), removedAt: null }
  const updatedAt = row.updatedAt.toISOString()
  try {
    const close = taskChange(scope, 'book-03', 'close', {
      confirmed: mode !== 'unconfirmed',
      version: row.version,
      updatedAt,
    })
    const closed = visibility(close, row)
    const reopen = taskChange(scope, close.id, 'reopen', {
      confirmed: true,
      version: mode === 'staleVersion' ? row.version - 1 : row.version,
      updatedAt: mode === 'staleTime' ? updatedAt : closed.updatedAt.toISOString(),
    })
    const opened = visibility(reopen, { ...row, ...closed })
    return {
      id: reopen.id,
      version: reopen.version,
      closed: [closed.closed, opened.closed],
      hidden: [closed.removedAt !== null, opened.removedAt !== null],
      advanced: opened.updatedAt > closed.updatedAt && closed.updatedAt > row.updatedAt,
    }
  } catch (error) {
    if (!(error instanceof ProjectHistoryError)) throw error
    return { error: error.code }
  }
}

type FullText = { fulltext: 1 | 2; fault?: 'version' | 'digest' | 'abort' }

async function readFullText({ fulltext, fault }: FullText) {
  const chunks = fulltext === 1 ? ['第一版 🌅\n', '<原文>未改'] : ['第二版 🌆\n', '终稿']
  const original = chunks.join('')
  const controller = new AbortController()
  const parts: number[] = []
  const saved = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    const part = parts.length
    const path = '/api/workbench/workspaces/studio/workbenches/cy/projects/sample/history/film'
    assert.equal(url, path + '/fulltext/' + fulltext + '?part=' + part)
    assert.equal(init?.method ?? 'GET', 'GET')
    assert.equal(init?.credentials, 'same-origin')
    parts.push(part)
    if (part === 1 && fault === 'abort') controller.abort()
    return Response.json({
      status: 'ok',
      historyId: 'film',
      versionNo: part === 1 && fault === 'version' ? 2 : fulltext,
      type: 'subtitle-srt',
      part,
      parts: chunks.length,
      length: Array.from(original).length,
      sha256: createHash('sha256').update(original).digest('hex'),
      text: part === 1 && fault === 'digest' ? '<原文>已改' : chunks[part],
    })
  }
  try {
    const base = projectHistoryBasePath('studio', 'sample')
    const text = await fetchProjectHistoryFullText(base, 'film', fulltext, controller.signal)
    return { text, parts }
  } catch (error) {
    if (!(error instanceof Error)) throw error
    return { error: error.name === 'AbortError' ? error.name : error.message }
  } finally {
    globalThis.fetch = saved
  }
}

type Input =
  | FullText
  | { reopen: Reopen }
  | { stage: EditApprovalStage; target: EditApprovalStage }
  | { version: number; digest: string }
  | { now: string; deleted: boolean }

await runAdapter((input: Input) => {
  if ('fulltext' in input) return readFullText(input)
  if ('reopen' in input) return reopenTask(input.reopen)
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
