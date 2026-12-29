import type { StudioBookDetail, StudioIdea } from '../../../../../../lib/book-studio-client.ts'
import copyStyles from './manuscript.module.css'

export function StudioCitations({
  book,
  source,
}: {
  book: StudioBookDetail
  source: Pick<StudioIdea, 'researchRun' | 'referenceIds'>
}) {
  if (!source.referenceIds.length) return null
  const { researchRun } = source
  return (
    <details className={copyStyles.referenceExtra}>
      <summary>
        引用参考 · {source.referenceIds.length} 条{researchRun && ' · 调研轮次 ' + researchRun}
      </summary>
      {source.referenceIds.map((id, index) => {
        const entry = book.references?.find(
          (row) => row.id === id && (!researchRun || row.researchRun === researchRun),
        )
        return (
          <p className={copyStyles.scriptPreview} key={index}>
            {entry ? entry.account + ' · ' + entry.caption : '参考记录不可用'}
          </p>
        )
      })}
    </details>
  )
}
