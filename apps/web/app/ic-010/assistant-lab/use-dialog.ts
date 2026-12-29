import { interactionOf, type Interaction } from './dialog-interaction.ts'
import { useCallback, useEffect, useRef, useState } from 'react'
import { readDialog, type ToolMode } from './assistant-api.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import type { AssistantRunResponse } from './assistant-types.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import { useClientActionLifecycle } from '../../../lib/client-action-lifecycle.ts'
import { dialogSlot } from './request-scope.ts'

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
type HistoryActivity = 'restore' | 'open' | 'earlier'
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
    async (turnKey?: string, signal?: AbortSignal) => {
      const result = await readDialog(
        workspaceId,
        canvasId,
        {
          canvasVersion,
          profileKey,
          modelId,
          configVersion,
          grantId: selectedGrantId || undefined,
          ...(toolMode === 'native' ? {} : { toolMode }),
          turnKey,
        },
        signal,
      )
      if (!result.ok) throw Error()
      return result.value
    },
    [workspaceId, canvasId, canvasVersion, profileKey, modelId, configVersion, selectedGrantId, toolMode],
  )
}

async function fetchPage(
  read: ReturnType<typeof useReader>,
  key: string,
  signal?: AbortSignal,
): Promise<Transcript> {
  if (!key) return empty
  const data = await read(key, signal)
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

export function useDialog(input: Input) {
  const read = useReader(input)
  const enabled = !!input.canvasId && !!input.profile
  const slot = dialogSlot(input)
  const history = useClientActionLifecycle<string, HistoryActivity, true>(JSON.stringify([enabled, slot]))
  const [sessions, setSessions] = useState<Session[]>([])
  const [dialog, setDialog] = useState<Transcript>(empty)
  const dialogRef = useRef(dialog)
  const sessionsRef = useRef(sessions)
  const pendingSelection = useRef<string | null>(null)
  dialogRef.current = dialog
  sessionsRef.current = sessions

  const remember = useCallback(
    (key: string) => {
      sessionStorage.setItem(slot, key)
    },
    [slot],
  )
  const commit = useCallback(
    (next: Transcript) => {
      sessionStorage.removeItem(slot + ':previous')
      sessionStorage.setItem(slot, next.key)
      dialogRef.current = next
      setDialog(next)
    },
    [slot],
  )

  const { restart } = history
  useEffect(() => {
    if (!enabled) return
    void restart({
      activity: 'restore',
      execute: async (signal) => {
        const list = rows<Session>((await read(undefined, signal)).sessions, 'key', 'title')
        const requested = pendingSelection.current
        const last = sessionStorage.getItem(slot)
        const previous = sessionStorage.getItem(slot + ':previous')
        const key =
          requested !== null
            ? requested || undefined
            : last === null
              ? list[0]?.key
              : (list.find((item) => item.key === last)?.key ??
                list.find((item) => item.key === previous)?.key)
        const restored = await fetchPage(read, key ?? '', signal)
        return { list, restored }
      },
      onSuccess: ({ list, restored }) => {
        sessionsRef.current = list
        setSessions(list)
        commit(restored)
      },
      onFailure: () => {
        sessionsRef.current = []
        setSessions([])
        dialogRef.current = empty
        setDialog(empty)
      },
      failureOf: () => true,
    })
  }, [enabled, slot, read, restart, commit])

  async function open(key: string, prepend = false) {
    if (prepend) {
      const base = dialogRef.current
      if (!base.earlier || !enabled) return
      await restart({
        activity: 'earlier',
        execute: (signal) => fetchPage(read, base.earlier, signal),
        onSuccess: (page) => {
          const current = dialogRef.current
          if (current.key !== base.key) return
          commit({ ...current, turns: [...page.turns, ...current.turns], earlier: page.earlier })
        },
        onFailure: () => {
          sessionsRef.current = []
          setSessions([])
          dialogRef.current = empty
          setDialog(empty)
        },
        failureOf: () => true,
      })
      return
    }
    pendingSelection.current = key
    history.cancel()
    if (!key) {
      commit(empty)
      return
    }
    if (!enabled) return
    await restart({
      activity: 'open',
      execute: (signal) => fetchPage(read, key, signal),
      onSuccess: commit,
      onFailure: () => {
        sessionsRef.current = []
        setSessions([])
        dialogRef.current = empty
        setDialog(empty)
      },
      failureOf: () => true,
    })
  }

  function append(
    key: string,
    question: string,
    response: AssistantRunResponse,
    sourceKey = dialogRef.current.key,
  ) {
    const current = dialogRef.current
    if (current.key !== sourceKey) return
    const { reply: answer, checkpointThrough, contextStart } = response
    const title =
      sessionsRef.current.find((item) => item.key === current.key)?.title ??
      Array.from(question).slice(0, 18).join('')
    const nextSessions = [{ key, title }, ...sessionsRef.current.filter((item) => item.key !== current.key)]
    sessionsRef.current = nextSessions
    setSessions(nextSessions)
    const number = (current.turns.at(-1)?.number ?? 0) + 1
    commit({
      ...current,
      interaction: response.interaction,
      key,
      contextStart,
      checkpointThrough,
      turns: [...current.turns, { number, question, answer }],
    })
  }

  return {
    ...dialog,
    slot,
    sessions,
    loading: history.busy,
    failed: history.error === true,
    remember,
    append,
    open,
  }
}
