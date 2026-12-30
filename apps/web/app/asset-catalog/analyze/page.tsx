import { CatalogScope } from '../CatalogScope.tsx'
import { DraftPanel } from '../../workbench/draft/DraftPanel.tsx'
import { ReferenceAnalysis } from './ReferenceAnalysis.tsx'
import '../../../public/asset-catalog/analyze.css'

export default function AnalysisPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  return (
    <CatalogScope searchParams={searchParams}>
      {(detail, query) => {
        const projects = detail.projects.filter((p) => p.canWrite)
        if (query.draftProjectId) {
          const selected = projects.filter((p) => p.id === query.draftProjectId)
          return selected.length ? (
            <main>
              <h1>{detail.label} · 项目草稿</h1>
              <DraftPanel detail={{ ...detail, projects: selected }} />
            </main>
          ) : (
            <main>项目不可用</main>
          )
        }
        if (!projects.length || typeof query.id !== 'string')
          return <main>请从对标资料详情选择资料和可写项目。</main>
        return (
          <ReferenceAnalysis
            key={query.id}
            scope={{ workspaceId: detail.workspace.id, workbench: detail.workbench }}
            id={query.id}
            projects={projects}
            initial={typeof query.projectId === 'string' ? query.projectId : undefined}
          />
        )
      }}
    </CatalogScope>
  )
}
