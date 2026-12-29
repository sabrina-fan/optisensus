import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { bundleClient, type BundleResource, type BundleSummary } from '../../../lib/bundles.ts'
import {
  editedPayload,
  isRemake,
  readProject,
  type Field,
  type Project,
} from './ui-ux-remake-import-model.ts'

function isPermissionError(error: unknown): boolean {
  return error instanceof Error && error.message.includes('权限已变化')
}

async function fetchBundles(
  client: ReturnType<typeof bundleClient>,
  live: RefObject<boolean>,
  setAllowed: Dispatch<SetStateAction<boolean>>,
  setItems: Dispatch<SetStateAction<BundleSummary[]>>,
): Promise<void> {
  try {
    const result = await client.list()
    if (!live.current) return
    setAllowed(result.canWrite)
    setItems(result.items.filter(isRemake))
  } catch (error) {
    if (live.current && isPermissionError(error)) setAllowed(false)
    throw error
  }
}

async function loadSelectedBundle(
  client: ReturnType<typeof bundleClient>,
  live: RefObject<boolean>,
  request: RefObject<string>,
  id: string,
  state: {
    setProject: Dispatch<SetStateAction<Project | null>>
    setIndex: Dispatch<SetStateAction<number>>
    setDirty: Dispatch<SetStateAction<boolean>>
  },
): Promise<void> {
  const detail = await client.detail(id)
  if (!live.current) return
  const next = readProject(detail)
  request.current = ''
  state.setProject(next)
  state.setIndex(0)
  state.setDirty(false)
}

function useOperation(dirty: boolean) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const locked = useRef(false)
  const dismissible = useRef(false)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  useEffect(() => {
    if (!dirty) return
    const prevent = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', prevent)
    return () => window.removeEventListener('beforeunload', prevent)
  }, [dirty])

  async function run(action: () => Promise<void>, options?: { dismissible?: boolean }) {
    if (!live.current || locked.current) return
    locked.current = true
    dismissible.current = options?.dismissible === true
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await action()
    } catch (e) {
      if (live.current) setError(e instanceof Error ? e.message : '操作失败，请重试。')
    } finally {
      if (live.current) setBusy(false)
      locked.current = false
      dismissible.current = false
    }
  }
  function discard() {
    return (
      live.current &&
      (!locked.current || dismissible.current) &&
      (!dirty || window.confirm('放弃未保存的镜头修改？'))
    )
  }
  return { busy, error, message, setMessage, run, locked, discard, live }
}

function useDraft() {
  const [project, setProject] = useState<Project | null>(null)
  const [dirty, setDirty] = useState(false)
  const operation = useOperation(dirty)
  const { locked, setMessage } = operation
  const [allowed, setAllowed] = useState(false)
  function edit(index: number, field: Field, value: string) {
    if (!project || project.row.visibility !== 'copy' || !allowed || locked.current) return
    const scenes = project.scenes.map((s, i) => (i === index ? { ...s, [field]: value } : s))
    setProject({ ...project, scenes })
    setDirty(true)
    setMessage('')
  }
  return { project, setProject, dirty, setDirty, operation, allowed, setAllowed, edit }
}

export function useImport(workspaceId: string) {
  const client = bundleClient(workspaceId, 'ic')
  const [items, setItems] = useState<BundleSummary[]>([])
  const { project, setProject, dirty, setDirty, operation, allowed, setAllowed, edit } = useDraft()
  const { run, discard, setMessage, busy, message, error, live } = operation
  const request = useRef('')
  const [index, setIndex] = useState(0)
  function select(id: string) {
    if (!discard()) return
    void run(() => loadSelectedBundle(client, live, request, id, { setProject, setIndex, setDirty }))
  }
  function commit() {
    if (!project || !allowed) return
    const { row } = project
    void run(async () => {
      const importing = row.visibility === 'shared'
      if (importing && !request.current) request.current = crypto.randomUUID()
      let result: BundleResource
      try {
        result = importing
          ? await client.copy(row.id, request.current)
          : await client.save(row, row.title, editedPayload(project))
      } catch (error) {
        if (live.current && isPermissionError(error)) setAllowed(false)
        throw error
      }
      if (!live.current) return
      const next = readProject(result)
      setProject(next)
      setDirty(false)
      setItems((current) => [result, ...current.filter((item) => item.id !== result.id)])
      setMessage((importing ? '已导入' : '已保存') + ' · 副本 v' + result.revision)
      request.current = ''
    })
  }
  return {
    index,
    setIndex,
    items,
    project,
    allowed,
    dirty,
    busy,
    message,
    error,
    select,
    commit,
    edit,
    discard,
    refresh: () => void run(() => fetchBundles(client, live, setAllowed, setItems), { dismissible: true }),
  }
}
