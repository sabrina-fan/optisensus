'use client'

import { useState } from 'react'
import { transitionLibraryJob } from '../../../../../../lib/library-client.ts'
import type { LibraryJob } from '../../../../../../lib/library-types.ts'
import {
  friendlyMessage,
  prepareTask,
  validateSelectionInput,
  type SelectionFormState,
} from './selection-model.ts'
import { newSceneDraft, type SceneDraft } from './SelectionSceneEditor.tsx'

type JobsInputs = { form: SelectionFormState; scenes: SceneDraft[] }

function useSelectionJobs(base: string, inputs: JobsInputs) {
  const [jobs, setJobs] = useState<LibraryJob[]>([])
  const [preparing, setPreparing] = useState(false)
  const [busyJobId, setBusyJobId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function runPrepare(): Promise<void> {
    const checked = validateSelectionInput(inputs.form, inputs.scenes)
    if (!checked.ok) {
      setError(checked.error)
      return
    }
    setPreparing(true)
    setError('')
    setNotice('')
    try {
      const job = await prepareTask(base, inputs.form, checked.value)
      if (!job) {
        setNotice('没有可用素材，未创建选镜预留。')
        return
      }
      setJobs((previous) => [job, ...previous].slice(0, 12))
      setNotice(`已创建选镜预留 ${job.id}，提交或取消前会保持占用。`)
    } catch (problem) {
      setError(friendlyMessage(problem, '自动选镜失败，请稍后重试'))
    } finally {
      setPreparing(false)
    }
  }

  async function runTransition(jobId: string, action: 'commit' | 'cancel'): Promise<void> {
    setBusyJobId(jobId)
    setError('')
    setNotice('')
    try {
      const updated = await transitionLibraryJob(base, jobId, action)
      setJobs((previous) => previous.map((job) => (job.id === jobId ? updated : job)))
      setNotice(action === 'commit' ? '已提交选镜方案并记录历史。' : '已取消选镜预留并释放占用。')
    } catch (problem) {
      setError(friendlyMessage(problem, '选镜任务操作失败'))
    } finally {
      setBusyJobId('')
    }
  }

  function clearFinished(): void {
    setJobs((previous) => previous.filter((job) => job.status === 'pending'))
  }

  return { jobs, preparing, busyJobId, error, notice, runPrepare, runTransition, clearFinished }
}

export function useSelectionController(base: string, initialBookId: string) {
  const [form, setForm] = useState<SelectionFormState>({
    bookId: initialBookId,
    fps: '30',
    purpose: 'footage',
    batchId: '',
  })
  const [scenes, setScenes] = useState<SceneDraft[]>(() => [newSceneDraft()])
  const jobs = useSelectionJobs(base, { form, scenes })
  return { form, setForm, scenes, setScenes, ...jobs }
}
