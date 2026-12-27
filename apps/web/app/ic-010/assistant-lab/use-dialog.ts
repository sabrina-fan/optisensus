import { interactionOf, type Interaction } from './dialog-interaction.ts'
import { useCallback, useEffect, useState } from 'react'
import { readDialog, type ToolMode } from './assistant-api.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import type { AssistantRunResponse } from './assistant-types.ts'
import { asRecord } from '../../../lib/identity-client.ts'

type Session = { key: string; title: string }
type Turn = { number: number; question: string; answer: string }
type Transcript = {
  interaction: Interaction
  checkpointThrough: number
  contextStart: number
  key: string
  turns: Turn[]
  earlier: string
}
type Input = {
  toolMode: ToolMode
  workspaceId: string
  canvasId: string
  canvasVersion: number
  profile: ModelCapability | undefined
  selectedGrantId: string
}
const empty: Transcript = {
  interaction: {},
  checkpointThrough: 0,
  contextStart: 1,
  key: '',
  turns: [],
  earlier: '',
}
function rows<T>(data: unknown, a: string, b: string) {
  if (!Array.isArray(data)) throw Error()
  for (const value of data) {
    const item = asRecord(value)
    if (typeof item?.[a] !== 'string' || typeof item[b] !== 'string') throw Error()
  }
  return data as T[]
}
function useReader({ workspaceId, canvasId, canvasVersion, profile, selectedGrantId, toolMode }: Input) {
  const profileKey = profile?.profileKey
  const modelId = profile?.modelId
  const configVersion = profile?.configVersion
  return useCallback(
    async (turnKey?: string) => {
      const result = await readDialog(workspaceId, canvasId, {
        canvasVersion,
        profileKey,
        modelId,
        configVersion,
        grantId: selectedGrantId || undefined,
        ...(toolMode === 'native' ? {} : { toolMode }),
        turnKey,
      })
      if (!result.ok) throw Error()
      return result.value
    },
    [workspaceId, canvasId, canvasVersion, profileKey, modelId, configVersion, selectedGrantId, toolMode],
  )
}
async function fetchPage(read: ReturnType<typeof useReader>, key: string) {
  if (!key) return empty
  const data = await read(key)
  const turns = rows<Turn>(data.turns, 'question', 'answer')
  if (!turns.every((t) => Number.isSafeInteger(t.number)) || typeof data.contextStart !== 'number')
    throw Error()
  return {
    key,
    interaction: interactionOf(data),
    turns,
    checkpointThrough: typeof data.checkpointThrough === 'number' ? data.checkpointThrough : 0,
    contextStart: data.contextStart,
    earlier: typeof data.earlier === 'string' ? data.earlier : '',
  }
}
function useLibrary(input: Input) {
  const read = useReader(input)
  const [sessions, setSessions] = useState<Session[]>([])
  const [dialog, setDialog] = useState(empty)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const enabled = !!input.canvasId && !!input.profile
  const slot =
    'ica-thread:' +
    JSON.stringify([
      input.workspaceId,
      input.canvasId,
      input.canvasVersion,
      input.selectedGrantId,
      input.profile?.profileKey,
      input.profile?.configVersion,
      ...(input.toolMode === 'native' ? [] : [input.toolMode]),
    ])
  useEffect(() => {
    if (!enabled) return
    let live = true
    setDialog(empty)
    setSessions([])
    setFailed(false)
    setLoading(true)
    async function load() {
      const list = rows<Session>((await read()).sessions, 'key', 'title')
      const last = sessionStorage.getItem(slot)
      const previous = sessionStorage.getItem(slot + ':previous')
      const key =
        last === null
          ? list[0]?.key
          : (list.find((item) => item.key === last)?.key ?? list.find((item) => item.key === previous)?.key)
      const restored = await fetchPage(read, key ?? '')
      if (live) {
        setSessions(list)
        setDialog(restored)
      }
    }
    void load()
      .catch(() => {
        if (live) setFailed(true)
      })
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
    }
  }, [enabled, read, slot])
  return { read, slot, sessions, setSessions, dialog, setDialog, loading, setLoading, failed, setFailed }
}
export function useDialog(input: Input) {
  const state = useLibrary(input)
  const { dialog, read, setDialog, sessions, setSessions, setLoading, setFailed, slot } = state
  function remember(key: string) {
    sessionStorage.setItem(slot, key)
  }
  function select(next: Transcript) {
    sessionStorage.removeItem(slot + ':previous')
    remember(next.key)
    setDialog(next)
  }
  async function open(key: string, prepend = false) {
    setLoading(true)
    setFailed(false)
    try {
      const page = await fetchPage(read, key)
      select(prepend ? { ...dialog, turns: [...page.turns, ...dialog.turns], earlier: page.earlier } : page)
    } catch {
      setDialog(empty)
      setSessions([])
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }
  function append(key: string, question: string, response: AssistantRunResponse) {
    const { reply: answer, checkpointThrough, contextStart } = response
    const title =
      sessions.find((item) => item.key === dialog.key)?.title ?? Array.from(question).slice(0, 18).join('')
    setSessions([{ key, title }, ...sessions.filter((item) => item.key !== dialog.key)])
    const number = (dialog.turns.at(-1)?.number ?? 0) + 1
    select({
      ...dialog,
      interaction: response.interaction,
      key,
      contextStart,
      checkpointThrough,
      turns: [...dialog.turns, { number, question, answer }],
    })
  }
  return { ...dialog, slot, sessions, loading: state.loading, failed: state.failed, remember, append, open }
}
