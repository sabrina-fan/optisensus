import type { OwnedTable } from './role-types.mts'

export const GENERATION_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'generation_history',
    model: 'GenerationHistory',
    delegate: 'generationHistory',
    role: 'assets_app',
  },
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'generation_history_events',
    model: 'GenerationHistoryEvent',
    delegate: 'generationHistoryEvent',
    role: 'assets_app',
  },
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'image_order_bindings',
    model: 'ImageOrderBinding',
    delegate: 'imageOrderBinding',
    role: 'assets_app',
  },
]
