import type { SimModeOutcome, SimModeStatus, SimUsage } from './mp-005-simulator-types.mts'

export function outcome(
  status: SimModeStatus,
  output: unknown,
  usage: SimUsage | null,
  error: SimModeOutcome['error'] = null,
  stream: SimModeOutcome['stream'] = null,
): SimModeOutcome {
  return { status, output, usage, error, stream }
}
