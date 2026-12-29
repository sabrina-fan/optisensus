import type { Metadata } from 'next'
import { HypitLab } from './HypitLab.tsx'

export const metadata: Metadata = {
  title: 'Hypit 导入与编译实验室 · Optisensus',
}

export const dynamic = 'force-dynamic'

export default function HypitLabPage() {
  return <HypitLab />
}
