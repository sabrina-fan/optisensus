import { useCallback, useEffect, useState } from 'react'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import {
  createSyntheticCanvas,
  loadCanvas,
  loadCanvasList,
  type CanvasProjectSummaryLite,
} from './assistant-api.ts'
import type { AssistantGrant } from './assistant-types.ts'

async function fetchActiveCanvases(workspaceId: string): Promise<{
  canvases: CanvasProjectSummaryLite[]
  error: string | null
}> {
  const listed = await loadCanvasList(workspaceId)
  if (!listed.ok) {
    return { canvases: [], error: `${listed.error.message}（${listed.error.code}）` }
  }
  return {
    canvases: listed.value.filter((item) => item.status === 'active'),
    error: null,
  }
}

function useCanvasCollection(workspaceId: string) {
  const [canvases, setCanvases] = useState<CanvasProjectSummaryLite[]>([])
  const [selectedCanvasId, setSelectedCanvasId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refreshToken, setRefreshToken] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    setCanvases([])
    setSelectedCanvasId('')
    void fetchActiveCanvases(workspaceId).then((result) => {
      if (!active) return
      setError(result.error)
      setCanvases(result.canvases)
      const saved = sessionStorage.getItem('ica-canvas:' + workspaceId)
      const first = result.canvases.find((c) => c.id === saved) ?? result.canvases[0]
      if (first) setSelectedCanvasId(first.id)
      else setLoading(false)
    })
    return () => {
      active = false
    }
  }, [workspaceId])

  useEffect(() => {
    if (selectedCanvasId) sessionStorage.setItem('ica-canvas:' + workspaceId, selectedCanvasId)
  }, [workspaceId, selectedCanvasId])
  async function reloadCanvases(preferId?: string): Promise<void> {
    const result = await fetchActiveCanvases(workspaceId)
    if (result.error) {
      setError(result.error)
      return
    }
    setCanvases(result.canvases)
    const currentExists = result.canvases.some((item) => item.id === selectedCanvasId)
    const target = preferId ?? (currentExists ? selectedCanvasId : (result.canvases[0]?.id ?? ''))
    if (target === selectedCanvasId) setRefreshToken((value) => value + 1)
    setSelectedCanvasId(target)
    if (!target) setLoading(false)
  }

  return {
    canvases,
    selectedCanvasId,
    setSelectedCanvasId,
    loading,
    setLoading,
    error,
    setError,
    refreshToken,
    reloadCanvases,
  }
}

function useCanvasDocument(
  workspaceId: string,
  selectedCanvasId: string,
  refreshToken: number,
  setLoading: (value: boolean) => void,
  setError: (value: string | null) => void,
) {
  const [canvas, setCanvas] = useState<CanvasProject | null>(null)

  useEffect(() => {
    let active = true
    if (!selectedCanvasId) {
      setCanvas(null)
      return
    }
    setLoading(true)
    void loadCanvas(workspaceId, selectedCanvasId).then((result) => {
      if (!active) return
      setLoading(false)
      if (!result.ok) {
        setCanvas(null)
        setError(`${result.error.message}（${result.error.code}）`)
        return
      }
      setCanvas(result.value)
    })
    return () => {
      active = false
    }
  }, [workspaceId, selectedCanvasId, refreshToken, setLoading, setError])

  return { canvas, setCanvas }
}

function useCanvasCreation(
  workspaceId: string,
  reloadCanvases: (preferId?: string) => Promise<void>,
  setError: (value: string | null) => void,
) {
  const [creating, setCreating] = useState(false)

  async function createCanvas(): Promise<void> {
    setCreating(true)
    setError(null)
    const created = await createSyntheticCanvas(
      workspaceId,
      `合成画布助手 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`,
    )
    setCreating(false)
    if (!created.ok) {
      setError(`${created.error.message}（${created.error.code}）`)
      return
    }
    await reloadCanvases(created.value.id)
  }

  return { creating, createCanvas: () => void createCanvas() }
}

export function useAssistantLabState(workspaceId: string) {
  const collection = useCanvasCollection(workspaceId)
  const document = useCanvasDocument(
    workspaceId,
    collection.selectedCanvasId,
    collection.refreshToken,
    collection.setLoading,
    collection.setError,
  )
  const creation = useCanvasCreation(workspaceId, collection.reloadCanvases, collection.setError)
  const [focus, setFocus] = useState<{ canvas: CanvasProject; nodeId: string }>()
  function applyCanvas(canvas: CanvasProject, nodeId?: string) {
    document.setCanvas((current) =>
      current?.id === canvas.id && current.version < canvas.version ? canvas : current,
    )
    setFocus(nodeId ? { canvas, nodeId } : undefined)
  }
  const canvases = collection.canvases.map((item) => {
    const current = document.canvas
    return current && current.id === item.id && current.version > item.version
      ? { ...item, version: current.version, name: current.name }
      : item
  })
  const focused = focus && focus.canvas === document.canvas ? focus.nodeId : ''
  const [grantList, setGrantList] = useState<AssistantGrant[]>([])
  const [refreshKey, setRefreshKey] = useState(0)
  const onMutated = useCallback(() => setRefreshKey((value) => value + 1), [])
  return {
    ...collection,
    ...document,
    ...creation,
    focused,
    canvases,
    applyCanvas,
    grantList,
    setGrantList,
    refreshKey,
    onMutated,
  }
}
