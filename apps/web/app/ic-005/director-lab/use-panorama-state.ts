'use client'

import { useEffect, useRef, useState } from 'react'
import {
  panoramaCandidates,
  loadPanoramaPixels,
  type PanoramaPixels,
  type PanoramaSourceContext,
} from './panorama-source.ts'
import { projectOf } from './document.ts'
import type { DirectorProject, LabDocument } from './model.ts'

export type PanoramaState =
  | { key: string; status: 'idle' | 'loading' }
  | { key: string; status: 'ready'; pixels: PanoramaPixels }
  | { key: string; status: 'error'; message: string }

function sourceKey(document: LabDocument, project: DirectorProject, context?: PanoramaSourceContext) {
  const pano = project.scene.panorama
  if (!pano) return ''
  const node = document.nodes.find((n) => n.id === pano.sourceNodeId)
  const media = document.media.find((m) => m.storageKey === node?.metadata.storageKey)
  const connected = panoramaCandidates(document).some((n) => n.id === pano.sourceNodeId)
  return JSON.stringify([
    context,
    document.directorId,
    pano.sourceNodeId,
    pano.sourceSha256,
    pano.mimeType,
    pano.bytes,
    pano.archived,
    connected,
    node?.metadata,
    media,
  ])
}

export function usePanoramaState(
  document: LabDocument,
  project: DirectorProject,
  sourceContext?: PanoramaSourceContext,
) {
  const panorama = project.scene.panorama
  const key = sourceKey(document, project, sourceContext)
  const documentRef = useRef(document)
  const contextRef = useRef(sourceContext)
  documentRef.current = document
  contextRef.current = sourceContext
  const [state, setState] = useState<PanoramaState>({ key: '', status: 'idle' })
  useEffect(() => {
    const currentDocument = documentRef.current
    const current = projectOf(currentDocument).scene.panorama
    if (!current) {
      setState({ key: '', status: 'idle' })
      return
    }
    let cancelled = false
    setState({ key, status: 'loading' })
    void loadPanoramaPixels(currentDocument, current, contextRef.current)
      .then((pixels) => {
        if (!cancelled) setState({ key, status: 'ready', pixels })
      })
      .catch((error: unknown) => {
        if (!cancelled)
          setState({
            key,
            status: 'error',
            message: error instanceof Error ? error.message : '全景图无法读取',
          })
      })
    return () => {
      cancelled = true
    }
  }, [key])
  const preview: PanoramaState = !panorama
    ? { key: '', status: 'idle' }
    : state.key !== key
      ? { key, status: 'loading' }
      : state
  const readPanorama = async (doc: LabDocument) => {
    const source = projectOf(doc).scene.panorama
    if (!source) return
    try {
      return await loadPanoramaPixels(doc, source, sourceContext)
    } catch (error) {
      // 同一来源重新选中也会产生新的预览，旧请求只能撤下发起时的那一帧。
      const message = error instanceof Error ? error.message : '全景图无法读取'
      setState((current) => (current === preview ? { key, status: 'error', message } : current))
      throw error
    }
  }
  return { preview, readPanorama }
}
