export type CleanupRole = 'source_original' | 'registered_output' | 'held_output' | 'late_output' | 'unknown'

export type CleanupObjectInput = {
  readonly objectVersion: string
  readonly role: CleanupRole
  readonly registered: boolean
  readonly held: boolean
  readonly retentionClass?: string
  readonly platformKnown: boolean
}

export type CleanupEntry = CleanupObjectInput & {
  readonly decision: 'retain' | 'isolate' | 'isolate_and_cleanup'
  readonly retain: boolean
  readonly cleanupEligible: boolean
  readonly reason: string
}

function retainEntry(input: CleanupObjectInput, reason: string): CleanupEntry {
  return { ...input, decision: 'retain', retain: true, cleanupEligible: false, reason }
}

function lateEntry(input: CleanupObjectInput): CleanupEntry {
  if (!input.platformKnown) return retainEntry(input, 'unknown_reference')
  if (input.retentionClass === 'temp') {
    return {
      ...input,
      decision: 'isolate_and_cleanup',
      retain: false,
      cleanupEligible: true,
      reason: 'late_unreferenced_temp',
    }
  }
  return {
    ...input,
    decision: 'isolate',
    retain: true,
    cleanupEligible: false,
    reason: 'late_unregistered_retained',
  }
}

export function classifyCleanupObject(input: CleanupObjectInput): CleanupEntry {
  if (input.role === 'source_original') return retainEntry(input, 'source_original')
  if (input.registered) return retainEntry(input, 'historical_registered')
  if (input.held) return retainEntry(input, 'held_reference')
  if (input.role === 'late_output') return lateEntry(input)
  if (!input.platformKnown) return retainEntry(input, 'unknown_reference')
  return retainEntry(input, 'not_cleanup_eligible')
}
