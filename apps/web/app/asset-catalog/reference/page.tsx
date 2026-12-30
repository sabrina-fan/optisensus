import { CatalogScope } from '../CatalogScope.tsx'
import { ReferenceEntry } from './ReferenceEntry.tsx'
import '../../../public/asset-catalog/reference.css'

type Query = Record<string, string | string[] | undefined>
export default function ReferencePage({ searchParams }: { searchParams: Promise<Query> }) {
  return (
    <CatalogScope searchParams={searchParams}>
      {(detail, query) => {
        const api = { workspaceId: detail.workspace.id, workbench: detail.workbench }
        return (
          <ReferenceEntry
            api={api}
            id={typeof query.id === 'string' ? query.id : ''}
            canWrite={detail.canWrite}
            projectId={typeof query.projectId === 'string' ? query.projectId : ''}
          />
        )
      }}
    </CatalogScope>
  )
}
