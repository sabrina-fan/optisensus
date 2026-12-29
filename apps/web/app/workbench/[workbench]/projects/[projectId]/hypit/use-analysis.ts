'use client'

import { useEffect, useRef, useState } from 'react'
import {
  isTerminalHypitFailure,
  post,
  type Draft,
  type Plan,
  type Project,
  type Source,
} from '../../../../../../lib/hypit.ts'
import type { DraftController } from './use-draft.ts'

type AnalysisOperation = Parameters<Parameters<DraftController['action']>[1]>[0]

type AnalysisAttempt = {
  project: Project
  state: DraftController
  source: Source
  run: string
  runId: number
  runRef: { current: number }
  signal: AbortSignal
}

type AnalysisInput = {
  project: Project
  source: Source
  draft: Draft
  run: string
  signal: AbortSignal
}

function analysisBody(draft: Draft, source: Source, run: string) {
  return {
    source,
    brief: draft.brief,
    targetSeconds: draft.targetSeconds,
    language: draft.language,
    mode: draft.mode,
    vision: draft.vision,
    director: draft.director,
    ...(draft.language ? { speech: draft.speech, speechVersion: draft.speechVersion ?? undefined } : {}),
    run,
  }
}

function requestAnalysis({ project, source, draft, run, signal }: AnalysisInput) {
  return post<{ plan?: Plan; stage?: string }>(project, 'analyze', analysisBody(draft, source, run), {
    signal,
  })
}

function analysisSpeechVersion(state: DraftController, draft: Draft) {
  if (!draft.language) return null
  if (draft.run) return draft.speechVersion
  return state.items.speech.find((item) => item.profileKey === draft.speech)?.configVersion ?? null
}

function isCurrentAnalysis(attempt: AnalysisAttempt, operation: AnalysisOperation): boolean {
  return attempt.runId === attempt.runRef.current && operation.isActive()
}

async function requestCurrentAnalysis(
  attempt: AnalysisAttempt,
  operation: AnalysisOperation,
  latest: Draft,
  speechVersion: number | null,
) {
  try {
    return await requestAnalysis({
      project: attempt.project,
      source: attempt.source,
      draft: { ...latest, speechVersion },
      run: attempt.run,
      signal: attempt.signal,
    })
  } catch (error) {
    if (isTerminalHypitFailure(error) && operation.isActive()) operation.patch({ run: '' })
    throw error
  }
}

function applyAnalysisResponse(
  attempt: AnalysisAttempt,
  operation: AnalysisOperation,
  response: { plan?: Plan; stage?: string },
) {
  if (!isCurrentAnalysis(attempt, operation)) return
  if (response.plan) {
    operation.patch({ plan: response.plan, task: null, run: '' })
    operation.show('方案已生成')
  } else {
    operation.show((response.stage ?? '正在分析') + '，可继续查询')
  }
}

async function runAnalysisAttempt(attempt: AnalysisAttempt, operation: AnalysisOperation) {
  if (!isCurrentAnalysis(attempt, operation)) return
  const latest = operation.read()
  const speechVersion = analysisSpeechVersion(attempt.state, latest)
  if (!latest.run) operation.patch({ run: attempt.run, speechVersion })
  const response = await requestCurrentAnalysis(attempt, operation, latest, speechVersion)
  applyAnalysisResponse(attempt, operation, response)
}

export function useAnalysis(project: Project, state: DraftController) {
  const { action } = state
  const [analyzing, setAnalyzing] = useState(false)
  const controllerRef = useRef<AbortController | null>(null)
  const runRef = useRef(0)

  useEffect(
    () => () => {
      runRef.current += 1
      controllerRef.current?.abort()
      controllerRef.current = null
    },
    [project.projectId, project.storageKey, project.workspaceId],
  )

  async function analyze() {
    if (state.isBusy()) return
    const current = state.read()
    const source = current.source
    if (!source) return
    const scope = state.captureScope()
    const runId = ++runRef.current
    const controller = new AbortController()
    controllerRef.current = controller
    if (state.isScopeCurrent(scope)) setAnalyzing(true)
    const run = current.run || crypto.randomUUID()
    const attempt: AnalysisAttempt = { project, state, source, run, runId, runRef, signal: controller.signal }
    try {
      await action(
        '检测切点、抽帧并分析原片',
        (operation) => runAnalysisAttempt(attempt, operation),
        '已停止等待分析，服务端可能继续处理',
      )
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (state.isScopeCurrent(scope)) setAnalyzing(false)
    }
  }

  return {
    analyzing,
    analyze,
    stopAnalyze: () => {
      runRef.current += 1
      controllerRef.current?.abort()
    },
  }
}
