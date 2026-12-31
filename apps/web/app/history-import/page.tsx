import { CatalogScope } from '../asset-catalog/CatalogScope.tsx'
import { HistoryImport } from './HistoryImport.tsx'
import '../../public/history-import/history.css'
type Query = Record<string, string | string[] | undefined>
export default function HistoryPage({ searchParams }: { searchParams: Promise<Query> }) {
  return (
    <CatalogScope searchParams={searchParams}>{(detail) => <HistoryImport detail={detail} />}</CatalogScope>
  )
}
