'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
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
  addTask: (task: VideoTaskRecord) => void
  replaceTask: (taskId: string, update: (task: VideoTaskRecord) => VideoTaskRecord) => void
}

function saveTasks(storageKey: string, tasks: readonly VideoTaskRecord[], required: boolean): void {
  try {
    window.localStorage.setItem(storageKey, serializeVideoTasks(tasks))
  } catch {
    if (required) throw new Error('无法保存即梦原单，请检查浏览器存储后再提交')
  }
}

export function useVideoTaskStore(storageKey: string, models: readonly ModelCapability[]): VideoTaskStore {
  const [tasks, setTasks] = useState<VideoTaskRecord[]>([])
  const [tasksLoaded, setTasksLoaded] = useState(false)
  const tasksRef = useRef<VideoTaskRecord[]>([])
  const persistTasks = useCallback(
    (next: VideoTaskRecord[], required = false) => {
      saveTasks(storageKey, next, required)
      tasksRef.current = next
      setTasks(next)
    },
    [storageKey],
  )
  const replaceTask = useCallback(
    (taskId: string, update: (task: VideoTaskRecord) => VideoTaskRecord) => {
      persistTasks(tasksRef.current.map((task) => (task.id === taskId ? update(task) : task)))
    },
    [persistTasks],
  )
  useEffect(() => {
    const loaded = parseVideoTasks(window.localStorage.getItem(storageKey))
    tasksRef.current = loaded
    setTasks(loaded)
    setTasksLoaded(true)
  }, [storageKey])
  useEffect(() => {
    const current = tasksRef.current
    const identified = current.map((t) => identifyOriginalProvider(t, models))
    if (identified.some((t, i) => t !== current[i])) persistTasks(identified)
  }, [models, persistTasks])
  function addTask(task: VideoTaskRecord) {
    if (tasksRef.current.some(needsOriginalOrder)) throw new Error('即梦原单尚未确认，请先核对原单')
    persistTasks([task, ...tasksRef.current], task.provider === 'jimeng')
  }
  return { tasks, tasksLoaded, tasksRef, addTask, replaceTask }
}
