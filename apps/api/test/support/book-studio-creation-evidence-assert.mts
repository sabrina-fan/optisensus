import assert from 'node:assert/strict'
import { draftOf } from './book-studio-http-assert.mts'
import type { CreationBookDetail, CreationRunView } from './book-studio-creation-http-support.mts'

export type CreationDraft = CreationBookDetail['drafts'][number]
export type CreationExport = CreationDraft['exports'][number]

export function creationDraftOf(book: CreationBookDetail, draftId: string): CreationDraft {
  return draftOf(book as unknown as Parameters<typeof draftOf>[0], draftId) as CreationDraft
}

export function assertFreeFragmentAndSandbox(freeExport: CreationExport): void {
  const freeMeta = freeExport.creation!.free as Record<string, unknown>
  const ast = freeMeta.ast as Record<string, unknown>
  assert.match(String(ast.fingerprint), /^[0-9a-f]{64}$/u)
  assert.deepEqual(ast.exports, ['Creative', 'CaptionArt'])
  assert.equal(typeof freeMeta.invocationId, 'string')
  assert.ok((freeMeta.invocationId as string).length > 0)
  const sandbox = freeMeta.sandbox as Record<string, unknown>
  assert.equal(sandbox.sandboxProfile, 'optisensus-render-sandbox@1')
  assert.equal(sandbox.frames, 252)
  assert.equal(sandbox.durationSeconds, 8.4)
  assert.equal(sandbox.blockedRequests, 0)
  assert.equal(sandbox.scratchCleaned, true)
  assert.equal(sandbox.publishableFiles, 0)
  const plan = sandbox.plan as Record<string, unknown>
  const network = plan.network as Record<string, unknown>
  assert.equal(network.mode, 'none')
  assert.deepEqual(network.allowlist, ['data:', 'about:'])
  assert.equal(network.blockAllExternal, true)
  assert.equal(network.cdpRequestGuard, true)
  const env = plan.env as Record<string, unknown>
  assert.equal(env.inheritHost, false)
  assert.equal(env.platformCredentials, 'cleared')
  assert.ok(
    (sandbox.envKeys as string[]).every((key) =>
      ['PATH', 'LANG', 'LC_ALL', 'TMPDIR', 'HOME', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'NODE_ENV'].includes(
        key,
      ),
    ),
  )
  const filesystem = plan.filesystem as Record<string, unknown>
  assert.equal(filesystem.scratchCleanup, 'always')
  assert.equal(filesystem.rootfs, 'read-only')
  const tempFiles = plan.tempFiles as Record<string, unknown>
  assert.equal(tempFiles.cleanupOnSuccess, true)
  assert.equal(tempFiles.cleanupOnFailure, true)
  assert.equal(tempFiles.cleanupOnTimeout, true)
}

export function assertFreeBindings(
  freeExport: CreationExport,
  confirmedRun: CreationRunView,
  env: { group: { account: { userId: string } }; rule: { id: string } },
  freeRun: CreationRunView,
  confirmation: Record<string, unknown>,
): void {
  const freeMeta = freeExport.creation!.free as Record<string, unknown>
  const freeConfirmation = freeMeta.confirmation as Record<string, unknown>
  assert.equal(freeConfirmation.id, confirmation.id)
  assert.equal(freeConfirmation.confirmedByUserId, env.group.account.userId)
  assert.equal(typeof freeConfirmation.confirmedAt, 'string')
  assert.equal((freeMeta.model as Record<string, unknown>).profileKey, 'free-default')
  assert.equal((freeMeta.billing as Record<string, unknown>).pricingRuleId, env.rule.id)
  assert.equal(confirmedRun.render?.stage, 'completed')
  assert.equal(freeRun.id, freeExport.creation?.runId)
}

export function confirmationOf(run: CreationRunView): {
  confirmationId: unknown
  billingDigest: unknown
  confirmed: true
} {
  const confirmation = run.confirmation
  assert.ok(confirmation)
  return {
    confirmationId: confirmation.id,
    billingDigest: confirmation.digest,
    confirmed: true,
  }
}
