import type { OwnedTable } from './role-types.mts'
import { ANIMATION_OWNERSHIP } from './animation-ownership.mts'
import { SCRIPT_PAIRING_OWNERSHIP } from './script-pairing-ownership.mts'

export const CY_OWNERSHIP: readonly OwnedTable[] = [...ANIMATION_OWNERSHIP, ...SCRIPT_PAIRING_OWNERSHIP]
