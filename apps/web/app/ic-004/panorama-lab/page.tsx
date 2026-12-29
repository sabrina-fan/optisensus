import type { Metadata } from 'next'
import { PanoramaLab } from './PanoramaLab.tsx'

export const metadata: Metadata = {
  title: '全景图与镜头实验室 · Optisensus',
}

export const dynamic = 'force-dynamic'

export default function PanoramaLabPage() {
  return <PanoramaLab />
}
