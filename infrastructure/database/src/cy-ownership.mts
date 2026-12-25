import type { OwnedTable } from './role-types.mts'
import { ANIMATION_OWNERSHIP } from './animation-ownership.mts'
import { MANUSCRIPT_OWNERSHIP } from './manuscript-ownership.mts'

export const CY_OWNERSHIP: readonly OwnedTable[] = [...ANIMATION_OWNERSHIP, ...MANUSCRIPT_OWNERSHIP]
