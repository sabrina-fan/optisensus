import { AccessError } from './access-policy.js'
import { completePlatformWrite } from './asset-preview-write-platform.js'
import { OUTPUT_FAILURE_MESSAGES, type OutputFailureCode } from './frame-output-verification.js'
import type { PlatformVersion } from './platform-assets.client.js'
import type { PlatformAssetsClient } from './platform-assets.client.js'
import type { TerminalOutputDecision } from './task-service-shared.js'
import type { TaskRecord } from './task-records.js'

type WriteDeps = { readonly platform: PlatformAssetsClient }

export type OutputWriteCaller = {
  readonly ownerNamespace: string
  readonly actorId: string
}

function failure(code: OutputFailureCode, detail?: Record<string, unknown>): TerminalOutputDecision {
  return {
    ok: false,
    code,
    message: OUTPUT_FAILURE_MESSAGES[code],
    ...(detail === undefined ? {} : { detail }),
  }
}

export type ResolvedOutput =
  | {
      readonly ok: true
      readonly output: Record<string, unknown>
      readonly version: PlatformVersion
    }
  | { readonly ok: false; readonly decision: TerminalOutputDecision }

async function completeOutputWrite(
  deps: WriteDeps,
  caller: OutputWriteCaller,
  output: Record<string, unknown>,
  objectVersion: string,
  fileName: string,
): Promise<ResolvedOutput> {
  const sha256 = output.sha256
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/u.test(sha256)) {
    return { ok: false, decision: failure('EVIDENCE_MISSING') }
  }
  try {
    const completed = await completePlatformWrite(deps.platform, caller, objectVersion, { sha256, fileName })
    if (completed.version.sha256 !== sha256) {
      return { ok: false, decision: failure('DIGEST_MISMATCH') }
    }
    return {
      ok: true,
      output: { ...output, objectVersion: completed.version.versionId },
      version: completed.version,
    }
  } catch (error) {
    if (!(error instanceof AccessError)) throw error
    if (error.code === 'ASSET_DIGEST_MISMATCH') return { ok: false, decision: failure('DIGEST_MISMATCH') }
    if (error.code === 'ASSET_SIZE_MISMATCH') return { ok: false, decision: failure('SIZE_MISMATCH') }
    return { ok: false, decision: failure('EVIDENCE_MISSING') }
  }
}

export async function resolveOutputVersion(
  deps: WriteDeps,
  caller: OutputWriteCaller,
  output: Record<string, unknown>,
  objectVersion: string,
  fileName: string,
): Promise<ResolvedOutput> {
  try {
    const version = await deps.platform.getVersion(caller, objectVersion)
    return { ok: true, output, version }
  } catch (error) {
    if (!(error instanceof AccessError)) throw error
  }
  return completeOutputWrite(deps, caller, output, objectVersion, fileName)
}

export async function resolveOutputObject(
  deps: WriteDeps,
  task: TaskRecord,
  output: Record<string, unknown>,
  objectVersion: string,
  fileName: string,
): Promise<ResolvedOutput> {
  return resolveOutputVersion(
    deps,
    { ownerNamespace: task.ownerNamespace, actorId: task.createdByUserId },
    output,
    objectVersion,
    fileName,
  )
}
