import { CatalogScope } from '../CatalogScope.tsx'
import { ReferenceBatch } from './ReferenceBatch.tsx'
import '../../../public/asset-catalog/catalog.css'
import '../../../public/asset-catalog/reference-batch.css'

type Query = Record<string, string | string[] | undefined>
export default function BatchPage({ searchParams }: { searchParams: Promise<Query> }) {
  return (
    <CatalogScope searchParams={searchParams}>
      {(detail) => (
        <ReferenceBatch
          workspaceId={detail.workspace.id}
          workbench={detail.workbench}
          canWrite={detail.canWrite}
        />
      )}
    </CatalogScope>
  )
}
