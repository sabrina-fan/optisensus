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
  sourceKey: string | null
  scope: string | null
  tasks: VideoTaskRecord[]
}

type TaskStoreRuntime = {
  stored: StoredTasks
  setStored: Dispatch<SetStateAction<StoredTasks>>
  storageScopeRef: { current: string }
  tasksRef: { current: VideoTaskRecord[] }
  tasksLoadedRef: { current: boolean }
  activeKeyRef: { current: string | null }
  activeScopeRef: { current: string | null }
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

function resolveStorageKey(storageKey: string, storageScope: string): string {
  const ownerKey = storageKey + ':owner'
  const scopedKey = storageKey + ':scope:' + storageScope
  if (window.localStorage.getItem(scopedKey) !== null) return scopedKey
  const owner = window.localStorage.getItem(ownerKey)
  if (owner === null) {
    try {
      window.localStorage.setItem(ownerKey, storageScope)
    } catch {
      // 存储受限时仍使用当前未分桶位置，提交会按既有逻辑报告无法保存。
    }
    return storageKey
  }
  return owner === storageScope ? storageKey : scopedKey
}

function useTaskStoreRuntime(storageScope: string): TaskStoreRuntime {
  const [stored, setStored] = useState<StoredTasks>({ sourceKey: null, scope: null, tasks: [] })
  const storageScopeRef = useRef(storageScope)
  storageScopeRef.current = storageScope
  const tasksRef = useRef<VideoTaskRecord[]>([])
  const tasksLoadedRef = useRef(false)
  const activeKeyRef = useRef<string | null>(null)
  const activeScopeRef = useRef<string | null>(null)
  const mountedRef = useRef(true)
  const tokenRef = useRef(0)
  const taskTokensRef = useRef(new Map<string, number>())
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      tasksLoadedRef.current = false
      activeKeyRef.current = null
      activeScopeRef.current = null
    }
  }, [])
  return {
    stored,
    setStored,
    storageScopeRef,
    tasksRef,
    tasksLoadedRef,
    activeKeyRef,
    activeScopeRef,
    mountedRef,
    tokenRef,
    taskTokensRef,
  }
}

function useTaskStorePersistence(runtime: TaskStoreRuntime, storageKey: string) {
  const { setStored, storageScopeRef, tasksRef, tasksLoadedRef, activeKeyRef, activeScopeRef, mountedRef } =
    runtime
  const storageScope = storageScopeRef.current
  const isReady = useCallback(
    () =>
      mountedRef.current &&
      tasksLoadedRef.current &&
      activeKeyRef.current !== null &&
      activeScopeRef.current === storageScope &&
      storageScopeRef.current === storageScope,
    [activeKeyRef, activeScopeRef, mountedRef, storageScope, storageScopeRef, tasksLoadedRef],
  )
  const persistTasks = useCallback(
    (next: VideoTaskRecord[], required = false): boolean => {
      const activeKey = activeKeyRef.current
      if (
        !mountedRef.current ||
        activeScopeRef.current !== storageScope ||
        storageScopeRef.current !== storageScope ||
        activeKey === null
      )
        return false
      saveTasks(activeKey, next, required)
      tasksRef.current = next
      setStored({ sourceKey: storageKey, scope: storageScope, tasks: next })
      return true
    },
    [
      activeKeyRef,
      activeScopeRef,
      mountedRef,
      setStored,
      storageKey,
      storageScope,
      storageScopeRef,
      tasksRef,
    ],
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

function useTaskStoreSync(
  runtime: TaskStoreRuntime,
  storageKey: string,
  storageScope: string,
  models: readonly ModelCapability[],
  persistTasks: (next: VideoTaskRecord[], required?: boolean) => boolean,
): void {
  const {
    stored,
    setStored,
    storageScopeRef,
    tasksRef,
    tasksLoadedRef,
    activeKeyRef,
    activeScopeRef,
    mountedRef,
    taskTokensRef,
  } = runtime
  useEffect(() => {
    const activeKey = resolveStorageKey(storageKey, storageScope)
    if (!mountedRef.current || storageScopeRef.current !== storageScope) return
    const loaded = parseVideoTasks(window.localStorage.getItem(activeKey))
    tasksRef.current = loaded
    tasksLoadedRef.current = true
    activeKeyRef.current = activeKey
    activeScopeRef.current = storageScope
    taskTokensRef.current.clear()
    setStored({ sourceKey: storageKey, scope: storageScope, tasks: loaded })
  }, [
    activeKeyRef,
    activeScopeRef,
    mountedRef,
    setStored,
    storageKey,
    storageScope,
    storageScopeRef,
    taskTokensRef,
    tasksLoadedRef,
    tasksRef,
  ])
  useEffect(() => {
    if (stored.sourceKey !== storageKey || stored.scope !== storageScope) return
    const current = tasksRef.current
    const identified = current.map((task) => identifyOriginalProvider(task, models))
    if (identified.some((task, index) => task !== current[index])) persistTasks(identified)
  }, [models, persistTasks, storageKey, storageScope, stored.scope, stored.sourceKey, tasksRef])
}

export function useVideoTaskStore(
  storageKey: string,
  storageScope: string,
  models: readonly ModelCapability[],
): VideoTaskStore {
  const runtime = useTaskStoreRuntime(storageScope)
  const { isReady, persistTasks } = useTaskStorePersistence(runtime, storageKey)
  const actions = useTaskStoreActions(runtime, isReady, persistTasks)
  useTaskStoreSync(runtime, storageKey, storageScope, models, persistTasks)
  const selected = runtime.stored.sourceKey === storageKey && runtime.stored.scope === storageScope
  return {
    tasks: selected ? runtime.stored.tasks : [],
    tasksLoaded: selected,
    tasksRef: runtime.tasksRef,
    ...actions,
  }
}
