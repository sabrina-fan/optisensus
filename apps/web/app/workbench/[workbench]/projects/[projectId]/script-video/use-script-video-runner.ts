'use client'

import { useCallback } from 'react'
import { ScriptVideoApiError, scriptVideoErrorText } from '../../../../../../lib/script-video-client.ts'
import type { ScriptVideoPatch } from './use-script-video-state.ts'

export type OperationOutcome<T> = { ok: true; value: T } | { ok: false; code: string; message: string }

type OperationInput<T> = {
  label: string
  fallback: string
  task: () => Promise<{ notice: string; value: T }>
}

export type ScriptVideoRunner = <T>(input: OperationInput<T>) => Promise<OperationOutcome<T>>

export function useScriptVideoRunner(patch: ScriptVideoPatch): ScriptVideoRunner {
  return useCallback(
    async <T>(input: OperationInput<T>): Promise<OperationOutcome<T>> => {
      patch({
        busy: input.label,
        error: null,
        errorCode: null,
        notice: null,
        actionStatus: { state: 'running', code: '', label: input.label },
      })
      try {
        const result = await input.task()
        patch({
          busy: null,
          notice: result.notice,
          actionStatus: { state: 'succeeded', code: '', label: input.label },
        })
        return { ok: true, value: result.value }
      } catch (cause) {
        const code = cause instanceof ScriptVideoApiError ? cause.code : ''
        const message = scriptVideoErrorText(cause, input.fallback)
        patch({
          busy: null,
          error: message,
          errorCode: code,
          actionStatus: { state: 'failed', code, label: input.label },
        })
        return { ok: false, code, message }
      }
    },
    [patch],
  )
}
