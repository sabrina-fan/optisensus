import type { PlatformAssetsClient } from './platform-assets.client.js'
import { resolveOutputVersion } from './frame-output-write.js'
import { mapRemakeTime, validateRemakeOutput, type RemakeOutputResult } from './remake-domain.js'
import type { ProbeResultV3 } from './mp-003-contract.js'
import type { RemakeFrameRecord, RemakeReferenceRecord } from './remake-store.js'
import type { TaskRuntime, TerminalOutputDecision } from './task-service-shared.js'
import { isRecord, type TaskSnapshot } from './remake-views.js'

export type RemakeOutputContext = {
  readonly platform: PlatformAssetsClient
  readonly entitlement: { readonly ownerNamespace: string }
  readonly userId: string
}

export type RemakeFrameOutputInput = {
  readonly context: RemakeOutputContext
  readonly reference: RemakeReferenceRecord
  readonly probe: ProbeResultV3
  readonly frame: RemakeFrameRecord
}

export type RemakeFrameOutputSyncInput = RemakeFrameOutputInput & {
  readonly snapshot: TaskSnapshot
}

function frameOutputSource(input: RemakeFrameOutputInput) {
  return {
    sourceVersionId: input.reference.sourceVersionId,
    sourceObjectVersion: input.reference.sourceObjectVersion,
    sourceSha256: input.reference.sha256,
    sourceByteSize: input.reference.byteSize,
    probe: input.probe,
  }
}

function resolutionReason(decision: TerminalOutputDecision): string {
  if (decision.ok) return 'output_unresolved'
  if (isRecord(decision.detail) && typeof decision.detail.reason === 'string') {
    return decision.detail.reason
  }
  return decision.code.toLowerCase()
}

async function resolveFrameOutput(
  input: RemakeFrameOutputInput,
  rawOutput: Record<string, unknown>,
): Promise<
  | { readonly ok: true; readonly output: Record<string, unknown> }
  | { readonly ok: false; readonly reason: string }
> {
  const objectVersion = rawOutput.objectVersion
  if (typeof objectVersion !== 'string' || objectVersion.length === 0) {
    return { ok: false, reason: 'object_version_missing' }
  }
  const resolved = await resolveOutputVersion(
    { platform: input.context.platform },
    {
      ownerNamespace: input.context.entitlement.ownerNamespace,
      actorId: input.context.userId,
    },
    rawOutput,
    objectVersion,
    `remake-frame-${input.frame.id}.png`,
  )
  if (!resolved.ok) return { ok: false, reason: resolutionReason(resolved.decision) }
  return { ok: true, output: resolved.output }
}

export function remakeFrameOutputVerifier(
  input: RemakeFrameOutputInput,
): NonNullable<TaskRuntime['verifyOutput']> {
  const mapped = mapRemakeTime(input.probe, input.frame.requestedTime)
  return async (_task, execution) => {
    const rawOutput = execution.output
    if (!mapped.ok || !isRecord(rawOutput)) return { ok: true, output: rawOutput }
    const source = frameOutputSource(input)
    const rawChecked = validateRemakeOutput(rawOutput, { source, mapping: mapped.mapping })
    if (!rawChecked.ok) return { ok: true, output: rawOutput }
    const resolved = await resolveFrameOutput(input, rawOutput)
    if (!resolved.ok) return { ok: true, output: rawOutput }
    const finalChecked = validateRemakeOutput(resolved.output, {
      source,
      mapping: mapped.mapping,
    })
    if (!finalChecked.ok) return { ok: true, output: rawOutput }
    return {
      ok: true,
      output: resolved.output,
      events: [
        {
          type: 'remake.output_verified',
          payload: {
            executionId: execution.executionId,
            outputObjectVersion: finalChecked.basis.output.objectVersion,
            sha256: finalChecked.basis.output.sha256,
            byteSize: finalChecked.basis.output.byteSize,
            width: finalChecked.basis.output.width,
            height: finalChecked.basis.output.height,
          },
        },
      ],
    }
  }
}

export async function checkedFrameOutput(input: RemakeFrameOutputSyncInput): Promise<RemakeOutputResult> {
  const mapped = mapRemakeTime(input.probe, input.frame.requestedTime)
  if (!mapped.ok) return { ok: false, reason: mapped.code.toLowerCase() }
  const source = frameOutputSource(input)
  const rawChecked = validateRemakeOutput(input.snapshot.output, { source, mapping: mapped.mapping })
  if (!rawChecked.ok) return rawChecked
  const resolved = await resolveFrameOutput(input, input.snapshot.output as Record<string, unknown>)
  if (!resolved.ok) return resolved
  return validateRemakeOutput(resolved.output, { source, mapping: mapped.mapping })
}
