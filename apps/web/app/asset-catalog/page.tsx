import { CatalogScope } from './CatalogScope.tsx'
import { Catalog } from './Catalog.tsx'
import '../../public/asset-catalog/catalog.css'
import '../../public/file-intake/intake.css'

type Query = Record<string, string | string[] | undefined>
export default function CatalogPage({ searchParams }: { searchParams: Promise<Query> }) {
  return (
    <CatalogScope searchParams={searchParams}>
      {(detail) => (
        <Catalog
          canWrite={detail.canWrite}
          projects={detail.projects}
          workspaceId={detail.workspace.id}
          workbench={detail.workbench}
        />
      )}
    </CatalogScope>
  )
}
