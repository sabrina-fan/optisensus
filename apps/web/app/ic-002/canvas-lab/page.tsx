import type { Metadata } from 'next'
import { CanvasLab } from './CanvasLab.tsx'

export const metadata: Metadata = {
  title: '画布视图与编辑 · Optisensus',
}

export const dynamic = 'force-dynamic'

export default function CanvasLabPage() {
  return <CanvasLab />
}
