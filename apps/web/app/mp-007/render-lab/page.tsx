import type { Metadata } from 'next'
import { RenderLab } from './RenderLab.tsx'

export const metadata: Metadata = {
  title: '隔离渲染实验室 · Optisensus',
}

export const dynamic = 'force-dynamic'

export default function RenderLabPage() {
  return <RenderLab />
}
