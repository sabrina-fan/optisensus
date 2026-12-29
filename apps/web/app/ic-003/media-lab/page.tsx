import type { Metadata } from 'next'
import { MediaLab } from './MediaLab.tsx'

export const metadata: Metadata = {
  title: '媒体节点实验室 · Optisensus',
}

export const dynamic = 'force-dynamic'

export default function MediaLabPage() {
  return <MediaLab />
}
