import { useEffect, useRef, useState } from 'react'
import { bundleClient, type BundleSummary } from '../../../lib/bundles.ts'
import {
  editedPayload,
  isRemake,
  readProject,
  type Field,
  type Project,
} from './ui-ux-remake-import-model.ts'

function useOperation(dirty: boolean) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const locked = useRef(false)
  useEffect(() => {
    if (!dirty) return
    const prevent = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', prevent)
    return () => window.removeEventListener('beforeunload', prevent)
  }, [dirty])

  async function run(action: () => Promise<void>) {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await action()
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败，请重试。')
    } finally {
      setBusy(false)
      locked.current = false
    }
  }
  function discard() {
    return !locked.current && (!dirty || window.confirm('放弃未保存的镜头修改？'))
  }
  return { busy, error, message, setMessage, run, locked, discard }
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
  const { run, discard, setMessage, busy, message, error } = operation
  const request = useRef('')
  const [index, setIndex] = useState(0)
  async function list() {
    const result = await client.list()
    setAllowed(result.canWrite)
    setItems(result.items.filter(isRemake))
  }
  function select(id: string) {
    if (!discard()) return
    void run(async () => {
      const next = readProject(await client.detail(id))
      request.current = ''
      setProject(next)
      setIndex(0)
      setDirty(false)
    })
  }
  function commit() {
    if (!project || !allowed) return
    const { row } = project
    void run(async () => {
      const importing = row.visibility === 'shared'
      if (importing && !request.current) request.current = crypto.randomUUID()
      const result = importing
        ? await client.copy(row.id, request.current)
        : await client.save(row, row.title, editedPayload(project))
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
    refresh: () => void run(list),
  }
}
