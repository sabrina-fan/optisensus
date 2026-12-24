'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  createSubtitleRow,
  defaultSourceAsset,
  videoAssetOptions,
  type EditorAssetOption,
} from '../../../../../../lib/editor-model.ts'
import type { DraftSubtitleRow, InitEditorForm } from '../../../../../../lib/editor-types.ts'

const INITIAL_FORM: InitEditorForm = {
  sourceAssetId: '',
  width: 1080,
  height: 1920,
  fps: 30,
  frameCount: 60,
  subtitles: [],
}

export function useEditorInitForm(assets: readonly EditorAssetOption[]) {
  const videos = useMemo(() => videoAssetOptions(assets), [assets])
  const [form, setForm] = useState<InitEditorForm>(INITIAL_FORM)
  const [sourceId, setSourceId] = useState('')
  const sequence = useRef(1)
  useEffect(() => {
    if (sourceId === '' && videos[0]) setSourceId(videos[0].id)
  }, [sourceId, videos])
  const source = videos.find((asset) => asset.id === sourceId) ?? defaultSourceAsset(assets)
  const patch = (next: Partial<InitEditorForm>) => setForm((current) => ({ ...current, ...next }))
  const addSubtitle = () => {
    const row = createSubtitleRow(`init-subtitle-${sequence.current}`, form.fps, form.frameCount)
    sequence.current += 1
    patch({ subtitles: [...form.subtitles, row] })
  }
  const changeSubtitle = (key: string, change: Partial<DraftSubtitleRow>) => {
    patch({
      subtitles: form.subtitles.map((row) => (row.key === key ? { ...row, ...change } : row)),
    })
  }
  const removeSubtitle = (key: string) =>
    patch({ subtitles: form.subtitles.filter((row) => row.key !== key) })
  return {
    videos,
    form,
    sourceId,
    source,
    setSourceId,
    patch,
    addSubtitle,
    changeSubtitle,
    removeSubtitle,
  }
}
