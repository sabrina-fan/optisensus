import type { Metadata } from 'next'
import { FramePlayer } from '../FramePlayer.tsx'
import { PREVIEW_SCENARIOS, buildPreviewConfig, parsePreviewScenario } from '../samples.ts'

export const metadata: Metadata = {
  title: '取帧播放器定位预览 · Optisensus',
}

export const dynamic = 'force-dynamic'

type PreviewPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}

export default async function FramePlayerPreviewPage({ searchParams }: PreviewPageProps) {
  const resolved = searchParams ? await searchParams : {}
  const raw = resolved.scenario
  const requested = Array.isArray(raw) ? raw[0] : raw
  const scenario = parsePreviewScenario(requested)
  const config = buildPreviewConfig(scenario)

  return (
    <>
      <FramePlayer config={config} />
      <footer hidden data-testid="preview-scenario" data-scenarios={PREVIEW_SCENARIOS.join(',')}>
        {scenario}
      </footer>
    </>
  )
}
