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

export function useAnalysis(project: Project, state: DraftController) {
  const { draft, patch, action, show } = state
  const [analyzing, setAnalyzing] = useState(false)
  const controllerRef = useRef<AbortController | null>(null)

  useEffect(() => () => controllerRef.current?.abort(), [])

  async function analyze() {
    const source = draft.source
    if (!source) return
    const controller = new AbortController()
    controllerRef.current = controller
    setAnalyzing(true)
    const run = draft.run || crypto.randomUUID()
    try {
      await action(
        '检测切点、抽帧并分析原片',
        async () => {
          const speechVersion = !draft.language
            ? null
            : draft.run
              ? draft.speechVersion
              : (state.items.speech.find((item) => item.profileKey === draft.speech)?.configVersion ?? null)
          if (!draft.run) patch({ run, speechVersion })
          let response: { plan?: Plan; stage?: string }
          try {
            response = await requestAnalysis({
              project,
              source,
              draft: { ...draft, speechVersion },
              run,
              signal: controller.signal,
            })
          } catch (error) {
            if (isTerminalHypitFailure(error)) patch({ run: '' })
            throw error
          }
          if (response.plan) {
            patch({ plan: response.plan, task: null, run: '' })
            show('方案已生成')
          } else {
            show((response.stage ?? '正在分析') + '，可继续查询')
          }
        },
        '已停止等待分析，服务端可能继续处理',
      )
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      setAnalyzing(false)
    }
  }

  return { analyzing, analyze, stopAnalyze: () => controllerRef.current?.abort() }
}
