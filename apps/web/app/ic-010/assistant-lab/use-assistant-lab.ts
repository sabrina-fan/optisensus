import { useCallback, useEffect, useRef, useState } from 'react'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import {
  createCanvas as createAssistantCanvas,
  loadCanvas,
  loadCanvasList,
  type CanvasProjectSummaryLite,
} from './assistant-api.ts'
import { syntheticCanvasDocument, type AssistantGrant } from './assistant-types.ts'

async function fetchActiveCanvases(workspaceId: string): Promise<{
  canvases: CanvasProjectSummaryLite[]
  error: string | null
  denied: boolean
}> {
  const listed = await loadCanvasList(workspaceId)
  if (!listed.ok) {
    return {
      canvases: [],
      denied: [401, 403].includes(listed.error.status),
      error: `${listed.error.message}（${listed.error.code}）`,
    }
  }
  return {
    canvases: listed.value.filter((item) => item.status === 'active'),
    error: null,
    denied: false,
  }
}

function preferredCanvas(canvases: CanvasProjectSummaryLite[], selected: string | null) {
  return canvases.find((item) => item.id === selected)?.id ?? canvases[0]?.id ?? ''
}

function useCanvasList(workspaceId: string) {
  const [canvases, setCanvases] = useState<CanvasProjectSummaryLite[]>([])
  const [selectedCanvasId, setSelectedCanvasId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [denied, setDenied] = useState(false)
  const revoked = useRef(false)
  const revoke = useCallback(() => {
    revoked.current = true
    setCanvases([])
    setSelectedCanvasId('')
    setDenied(true)
    setLoading(false)
  }, [])

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    setCanvases([])
    setSelectedCanvasId('')
    void fetchActiveCanvases(workspaceId).then((result) => {
      if (!active) return
      setError(result.error)
      if (result.denied) return revoke()
      setCanvases(result.canvases)
      const saved = sessionStorage.getItem('ica-canvas:' + workspaceId)
      const first = preferredCanvas(result.canvases, saved)
      if (first) setSelectedCanvasId(first)
      else setLoading(false)
    })
    return () => {
      active = false
    }
  }, [workspaceId, revoke])

  useEffect(() => {
    if (selectedCanvasId) sessionStorage.setItem('ica-canvas:' + workspaceId, selectedCanvasId)
  }, [workspaceId, selectedCanvasId])
  return {
    canvases,
    setCanvases,
    selectedCanvasId,
    setSelectedCanvasId,
    loading,
    setLoading,
    error,
    setError,
    denied,
    revoke,
    revoked,
  }
}

function useCanvasCollection(workspaceId: string) {
  const list = useCanvasList(workspaceId)
  const {
    denied,
    revoked,
    revoke,
    setError,
    setCanvases,
    selectedCanvasId,
    setSelectedCanvasId,
    setLoading,
  } = list
  const [refreshToken, setRefreshToken] = useState(0)
  async function reloadCanvases(preferId?: string): Promise<void> {
    if (denied) {
      window.location.reload()
      return
    }
    const result = await fetchActiveCanvases(workspaceId)
    if (revoked.current) return
    setError(result.error)
    if (result.denied) return revoke()
    if (result.error) return
    setCanvases(result.canvases)
    const target = preferId ?? preferredCanvas(result.canvases, selectedCanvasId)
    if (target === selectedCanvasId) setRefreshToken((value) => value + 1)
    setSelectedCanvasId(target)
    if (!target) setLoading(false)
  }

  const { canvases, loading, error } = list
  return {
    canvases,
    selectedCanvasId,
    setSelectedCanvasId,
    loading,
    setLoading,
    error,
    setError,
    denied,
    revoke,
    refreshToken,
    reloadCanvases,
  }
}

function useCanvasDocument(workspaceId: string, collection: ReturnType<typeof useCanvasCollection>) {
  const { selectedCanvasId, refreshToken, revoke, setLoading, setError } = collection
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
        if ([401, 403].includes(result.error.status)) revoke()
        setCanvas(null)
        setError(`${result.error.message}（${result.error.code}）`)
        return
      }
      if (
        result.value.id !== selectedCanvasId ||
        result.value.status !== 'active' ||
        result.value.deletedAt !== null
      ) {
        setCanvas(null)
        setError('该画布已不可用，请刷新画布列表。')
        return
      }
      setError(null)
      setCanvas(result.value)
    })
    return () => {
      active = false
    }
  }, [workspaceId, selectedCanvasId, refreshToken, revoke, setLoading, setError])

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
    const created = await createAssistantCanvas(
      workspaceId,
      `合成画布助手 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`,
      syntheticCanvasDocument(),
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
  const document = useCanvasDocument(workspaceId, collection)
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
    canvas:
      !collection.denied && document.canvas?.id === collection.selectedCanvasId ? document.canvas : null,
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
