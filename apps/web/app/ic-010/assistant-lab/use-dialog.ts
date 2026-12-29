import { interactionOf, type Interaction } from './dialog-interaction.ts'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react'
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

type DialogStore = {
  dialogRef: MutableRefObject<Transcript>
  sessionsRef: MutableRefObject<Session[]>
  setSessions: Dispatch<SetStateAction<Session[]>>
  setDialog: Dispatch<SetStateAction<Transcript>>
}

function resetDialog(store: DialogStore) {
  store.sessionsRef.current = []
  store.setSessions([])
  store.dialogRef.current = empty
  store.setDialog(empty)
}

function restoredKey(
  requested: string | null,
  list: Session[],
  last: string | null,
  previous: string | null,
) {
  if (requested !== null) return requested || undefined
  if (last === null) return list[0]?.key
  return list.find((item) => item.key === last)?.key ?? list.find((item) => item.key === previous)?.key
}

type OpenContext = {
  enabled: boolean
  read: ReturnType<typeof useReader>
  dialogRef: MutableRefObject<Transcript>
  pendingSelection: MutableRefObject<string | null>
  commit: (next: Transcript) => void
  cancel: () => void
  restart: ReturnType<typeof useClientActionLifecycle<string, HistoryActivity, true>>['restart']
  clear: () => void
}

async function openEarlier(context: OpenContext) {
  const base = context.dialogRef.current
  if (!base.earlier || !context.enabled) return
  await context.restart({
    activity: 'earlier',
    execute: (signal) => fetchPage(context.read, base.earlier, signal),
    onSuccess: (page) => {
      const current = context.dialogRef.current
      if (current.key !== base.key) return
      context.commit({ ...current, turns: [...page.turns, ...current.turns], earlier: page.earlier })
    },
    onFailure: context.clear,
    failureOf: () => true,
  })
}

async function openKey(context: OpenContext, key: string) {
  context.pendingSelection.current = key
  context.cancel()
  if (!key) {
    context.commit(empty)
    return
  }
  if (!context.enabled) return
  await context.restart({
    activity: 'open',
    execute: (signal) => fetchPage(context.read, key, signal),
    onSuccess: context.commit,
    onFailure: context.clear,
    failureOf: () => true,
  })
}

type AppendContext = DialogStore & { commit: (next: Transcript) => void }

function appendTurn(
  context: AppendContext,
  key: string,
  question: string,
  response: AssistantRunResponse,
  sourceKey = context.dialogRef.current.key,
) {
  const current = context.dialogRef.current
  if (current.key !== sourceKey) return
  const { reply: answer, checkpointThrough, contextStart } = response
  const title =
    context.sessionsRef.current.find((item) => item.key === current.key)?.title ??
    Array.from(question).slice(0, 18).join('')
  const nextSessions = [
    { key, title },
    ...context.sessionsRef.current.filter((item) => item.key !== current.key),
  ]
  context.sessionsRef.current = nextSessions
  context.setSessions(nextSessions)
  const number = (current.turns.at(-1)?.number ?? 0) + 1
  context.commit({
    ...current,
    interaction: response.interaction,
    key,
    contextStart,
    checkpointThrough,
    turns: [...current.turns, { number, question, answer }],
  })
}

type RestoreDialogInput = {
  enabled: boolean
  slot: string
  read: ReturnType<typeof useReader>
  restart: ReturnType<typeof useClientActionLifecycle<string, HistoryActivity, true>>['restart']
  commit: (next: Transcript) => void
  pendingSelection: MutableRefObject<string | null>
  store: DialogStore
}

function useRestoreDialog({
  enabled,
  slot,
  read,
  restart,
  commit,
  pendingSelection,
  store,
}: RestoreDialogInput) {
  useEffect(() => {
    if (!enabled) return
    void restart({
      activity: 'restore',
      execute: async (signal) => {
        const list = rows<Session>((await read(undefined, signal)).sessions, 'key', 'title')
        const key = restoredKey(
          pendingSelection.current,
          list,
          sessionStorage.getItem(slot),
          sessionStorage.getItem(slot + ':previous'),
        )
        const restored = await fetchPage(read, key ?? '', signal)
        return { list, restored }
      },
      onSuccess: ({ list, restored }) => {
        store.sessionsRef.current = list
        store.setSessions(list)
        commit(restored)
      },
      onFailure: () => resetDialog(store),
      failureOf: () => true,
    })
  }, [enabled, slot, read, restart, commit, pendingSelection, store])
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
  const store = useMemo<DialogStore>(() => ({ dialogRef, sessionsRef, setSessions, setDialog }), [])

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
  useRestoreDialog({ enabled, slot, read, restart, commit, pendingSelection, store })

  const clear = () => resetDialog(store)
  const openContext: OpenContext = {
    enabled,
    read,
    dialogRef,
    pendingSelection,
    commit,
    cancel: history.cancel,
    restart,
    clear,
  }

  return {
    ...dialog,
    slot,
    sessions,
    loading: history.busy,
    failed: history.error === true,
    remember,
    append: (key: string, question: string, response: AssistantRunResponse, sourceKey?: string) =>
      appendTurn({ ...store, commit }, key, question, response, sourceKey),
    open: (key: string, prepend = false) => (prepend ? openEarlier(openContext) : openKey(openContext, key)),
  }
}
