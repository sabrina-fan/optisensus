'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { parseVideoTasks, serializeVideoTasks } from '../../../../../../lib/video-generation-tasks.ts'
import type { VideoTaskRecord } from '../../../../../../lib/video-generation-types.ts'

export type VideoTaskStore = {
  tasks: VideoTaskRecord[]
  tasksLoaded: boolean
  tasksRef: { current: VideoTaskRecord[] }
  persistTasks: (next: VideoTaskRecord[]) => void
  replaceTask: (taskId: string, update: (task: VideoTaskRecord) => VideoTaskRecord) => void
}

function saveTasks(storageKey: string, tasks: readonly VideoTaskRecord[]): void {
  try {
    window.localStorage.setItem(storageKey, serializeVideoTasks(tasks))
  } catch {
    // 本地存储不可用时仍保留内存中的任务状态
  }
}

export function useVideoTaskStore(storageKey: string): VideoTaskStore {
  const [tasks, setTasks] = useState<VideoTaskRecord[]>([])
  const [tasksLoaded, setTasksLoaded] = useState(false)
  const tasksRef = useRef<VideoTaskRecord[]>([])
  const persistTasks = useCallback(
    (next: VideoTaskRecord[]) => {
      tasksRef.current = next
      setTasks(next)
      saveTasks(storageKey, next)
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
  return { tasks, tasksLoaded, tasksRef, persistTasks, replaceTask }
}
