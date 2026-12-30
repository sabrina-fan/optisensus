import type { OwnedTable } from './role-types.mts'

export const CATALOG_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'personal_assets',
    model: 'personalAsset',
    delegate: 'personalAsset',
    role: 'assets_app',
  },
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'personal_asset_versions',
    model: 'personalAssetVersion',
    delegate: 'personalAssetVersion',
    role: 'assets_app',
  },
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'personal_asset_references',
    model: 'personalAssetReference',
    delegate: 'personalAssetReference',
    role: 'assets_app',
  },
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'personal_asset_sync_states',
    model: 'personalAssetSyncState',
    delegate: 'personalAssetSyncState',
    role: 'assets_app',
  },
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'asset_catalog_entries',
    model: 'assetCatalogEntry',
    delegate: 'assetCatalogEntry',
    role: 'assets_app',
  },
  {
    owner: 'platform/assets',
    schema: 'business',
    table: 'asset_catalog_publications',
    model: 'assetCatalogPublication',
    delegate: 'assetCatalogPublication',
    role: 'assets_app',
  },
]
