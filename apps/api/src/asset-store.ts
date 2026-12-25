import { connectGeneratedClient, type ConnectedBusinessClient } from '@optisensus/database'
import { assetStoreOperations } from './asset-store-assets.js'
import { draftStoreOperations } from './draft-store.js'
import { generatedStoreOperations } from './asset-store-generated.js'
import { importAssetStoreOperations } from './asset-store-import.js'
import { outboxStoreOperations } from './asset-store-outbox.js'
import { referenceStoreOperations } from './asset-store-references.js'
import { uploadStoreOperations } from './asset-store-upload.js'

export { AssetStoreConflictError as AssetStoreConflict } from './asset-store-tx.js'
export type {
  AddVersionCompleteInput,
  CreateAssetCompleteInput,
  CreateReferenceInput,
  CreateUploadIntentInput,
  OutboxInput,
  ReferenceKey,
  RegisterGeneratedArtifactInput,
  ReplaceReferenceInput,
  StoreInput,
} from './asset-store-types.js'

function operations(assetsClient: ConnectedBusinessClient) {
  return {
    ...uploadStoreOperations(assetsClient),
    ...assetStoreOperations(assetsClient),
    ...referenceStoreOperations(assetsClient),
    ...outboxStoreOperations(assetsClient),
    ...importAssetStoreOperations(assetsClient),
    ...draftStoreOperations(assetsClient),
    ...generatedStoreOperations(assetsClient),
  }
}

export type AssetStore = ReturnType<typeof operations> & {
  disconnect(): Promise<void>
}

export async function connectAssetStore(assetsUrl: string): Promise<AssetStore> {
  const assetsClient = await connectGeneratedClient('business', assetsUrl)
  return {
    ...operations(assetsClient),
    async disconnect() {
      await assetsClient.$disconnect().catch(() => undefined)
    },
  }
}
