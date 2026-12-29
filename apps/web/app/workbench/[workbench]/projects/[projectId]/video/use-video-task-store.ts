'use client'

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import {
  needsOriginalOrder,
  identifyOriginalProvider,
  parseVideoTasks,
  serializeVideoTasks,
} from '../../../../../../lib/video-generation-tasks.ts'
import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import type { VideoTaskRecord } from '../../../../../../lib/video-generation-types.ts'

export type VideoTaskStore = {
  tasks: VideoTaskRecord[]
  tasksLoaded: boolean
  tasksRef: { current: VideoTaskRecord[] }
  addTask: (task: VideoTaskRecord) => number
  beginTaskRequest: (taskId: string) => number
  replaceTask: (taskId: string, update: (task: VideoTaskRecord) => VideoTaskRecord, token?: number) => boolean
}

type StoredTasks = {
  scope: string | null
  tasks: VideoTaskRecord[]
}

type TaskStoreRuntime = {
  stored: StoredTasks
  setStored: Dispatch<SetStateAction<StoredTasks>>
  accountKeyRef: { current: string }
  tasksRef: { current: VideoTaskRecord[] }
  activeKeyRef: { current: string | null }
  mountedRef: { current: boolean }
  tokenRef: { current: number }
  taskTokensRef: { current: Map<string, number> }
}

function saveTasks(storageKey: string, tasks: readonly VideoTaskRecord[], required: boolean): void {
  try {
    window.localStorage.setItem(storageKey, serializeVideoTasks(tasks))
  } catch {
    if (required) throw new Error('无法保存即梦原单，请检查浏览器存储后再提交')
  }
}

// 只读取当前已验证会话的旧桶。无归属、其他会话和旧原件均不改写。
function loadTasks(legacyKey: string, accountKey: string, legacyScope: string | undefined) {
  try {
    const storage = window.localStorage
    const current = storage.getItem(accountKey)
    if (current !== null || !legacyScope) return parseVideoTasks(current)
    const scoped = storage.getItem(legacyKey + ':scope:' + legacyScope)
    const raw =
      scoped ?? (storage.getItem(legacyKey + ':owner') === legacyScope ? storage.getItem(legacyKey) : null)
    const tasks = parseVideoTasks(raw)
    if (tasks.length) saveTasks(accountKey, tasks, false)
    return tasks
  } catch {
    return []
  }
}

function useTaskStoreRuntime(accountKey: string): TaskStoreRuntime {
  const [stored, setStored] = useState<StoredTasks>({ scope: null, tasks: [] })
  const accountKeyRef = useRef(accountKey)
  accountKeyRef.current = accountKey
  const tasksRef = useRef<VideoTaskRecord[]>([])
  const activeKeyRef = useRef<string | null>(null)
  const mountedRef = useRef(true)
  const tokenRef = useRef(0)
  const taskTokensRef = useRef(new Map<string, number>())
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      activeKeyRef.current = null
    }
  }, [])
  return {
    stored,
    setStored,
    accountKeyRef,
    tasksRef,
    activeKeyRef,
    mountedRef,
    tokenRef,
    taskTokensRef,
  }
}

function useTaskStorePersistence(runtime: TaskStoreRuntime, accountKey: string) {
  const { setStored, accountKeyRef, tasksRef, activeKeyRef, mountedRef } = runtime
  const isReady = useCallback(
    () => mountedRef.current && activeKeyRef.current === accountKey && accountKeyRef.current === accountKey,
    [activeKeyRef, mountedRef, accountKey, accountKeyRef],
  )
  const persistTasks = useCallback(
    (next: VideoTaskRecord[], required = false): boolean => {
      if (!isReady()) return false
      saveTasks(accountKey, next, required)
      tasksRef.current = next
      setStored({ scope: accountKey, tasks: next })
      return true
    },
    [isReady, setStored, accountKey, tasksRef],
  )
  return { isReady, persistTasks }
}

function useTaskStoreActions(
  runtime: TaskStoreRuntime,
  isReady: () => boolean,
  persistTasks: (next: VideoTaskRecord[], required?: boolean) => boolean,
) {
  const { tasksRef, tokenRef, taskTokensRef } = runtime
  const beginTaskRequest = useCallback(
    (taskId: string): number => {
      if (!isReady()) return -1
      const token = ++tokenRef.current
      taskTokensRef.current.set(taskId, token)
      return token
    },
    [isReady, taskTokensRef, tokenRef],
  )
  const replaceTask = useCallback(
    (taskId: string, update: (task: VideoTaskRecord) => VideoTaskRecord, token?: number): boolean => {
      if (!isReady()) return false
      if (token !== undefined && taskTokensRef.current.get(taskId) !== token) return false
      if (!tasksRef.current.some((task) => task.id === taskId)) return false
      const next = tasksRef.current.map((task) => (task.id === taskId ? update(task) : task))
      return persistTasks(next)
    },
    [isReady, persistTasks, taskTokensRef, tasksRef],
  )
  const addTask = useCallback(
    (task: VideoTaskRecord): number => {
      if (!isReady()) return -1
      if (tasksRef.current.some(needsOriginalOrder)) throw new Error('即梦原单尚未确认，请先核对原单')
      const token = ++tokenRef.current
      taskTokensRef.current.set(task.id, token)
      try {
        if (!persistTasks([task, ...tasksRef.current], task.provider === 'jimeng')) {
          taskTokensRef.current.delete(task.id)
          return -1
        }
        return token
      } catch (error) {
        taskTokensRef.current.delete(task.id)
        throw error
      }
    },
    [isReady, persistTasks, taskTokensRef, tasksRef, tokenRef],
  )
  return { beginTaskRequest, replaceTask, addTask }
}

type TaskKeys = { accountKey: string; legacyKey: string; legacyScope: string | undefined }

function useTaskStoreSync(
  runtime: TaskStoreRuntime,
  { accountKey, legacyKey, legacyScope }: TaskKeys,
  models: readonly ModelCapability[],
  persistTasks: (next: VideoTaskRecord[], required?: boolean) => boolean,
): void {
  const { stored, setStored, accountKeyRef, tasksRef, activeKeyRef, mountedRef, taskTokensRef } = runtime
  useEffect(() => {
    if (!mountedRef.current || accountKeyRef.current !== accountKey) return
    const loaded = loadTasks(legacyKey, accountKey, legacyScope)
    tasksRef.current = loaded
    activeKeyRef.current = accountKey
    taskTokensRef.current.clear()
    setStored({ scope: accountKey, tasks: loaded })
  }, [
    activeKeyRef,
    legacyScope,
    mountedRef,
    setStored,
    legacyKey,
    accountKey,
    accountKeyRef,
    taskTokensRef,
    tasksRef,
  ])
  useEffect(() => {
    if (stored.scope !== accountKey) return
    const current = tasksRef.current
    const identified = current.map((task) => identifyOriginalProvider(task, models))
    if (identified.some((task, index) => task !== current[index])) persistTasks(identified)
  }, [models, persistTasks, accountKey, stored.scope, tasksRef])
}

export function useVideoTaskStore(keys: TaskKeys, models: readonly ModelCapability[]): VideoTaskStore {
  const { accountKey } = keys
  const runtime = useTaskStoreRuntime(accountKey)
  const { isReady, persistTasks } = useTaskStorePersistence(runtime, accountKey)
  const actions = useTaskStoreActions(runtime, isReady, persistTasks)
  useTaskStoreSync(runtime, keys, models, persistTasks)
  const selected = runtime.stored.scope === accountKey
  return {
    tasks: selected ? runtime.stored.tasks : [],
    tasksLoaded: selected,
    tasksRef: runtime.tasksRef,
    ...actions,
  }
}
