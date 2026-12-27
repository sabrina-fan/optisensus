import type { OwnedTable } from './role-types.mts'

export const HYPIT_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'hypit_build_runs',
    model: 'HypitBuildRun',
    delegate: 'hypitBuildRun',
    role: 'assets_app',
  },
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'hypit_media_runs',
    model: 'HypitMediaRun',
    delegate: 'hypitMediaRun',
    role: 'assets_app',
  },
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'hypit_media_receipts',
    model: 'HypitMediaReceipt',
    delegate: 'hypitMediaReceipt',
    role: 'assets_app',
  },
]
