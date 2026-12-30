'use client'

import { useRouter } from 'next/navigation.js'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { AssetPanelData, IntegrationScope } from '../../../lib/integration-types.ts'
import type { IntegrationFailure, IntegrationResult } from '../../../lib/integration-failure.ts'
import { loadAssetPanel } from '../../../lib/integration-request.ts'
import type { IntegrationSelection } from './integration-selection.ts'

type Router = ReturnType<typeof useRouter>

export type AssetViewData = AssetPanelData & {
  detail: NonNullable<AssetPanelData['detail']>
}

export type AssetViewState =
  | { kind: 'loading' }
  | { kind: 'empty' }
  | { kind: 'data'; data: AssetViewData }
  | { kind: 'error'; error: IntegrationFailure }

async function loadAssetView(
  scope: IntegrationScope,
  signal: AbortSignal,
): Promise<IntegrationResult<AssetViewState>> {
  const result = await loadAssetPanel(scope, signal)
  if (result.kind !== 'data') return result
  if (!result.data.detail) return { kind: 'data', data: { kind: 'empty' } }
  return {
    kind: 'data',
    data: { kind: 'data', data: { ...result.data, detail: result.data.detail } },
  }
}

export function useAssetState(selection: IntegrationSelection, router: Router) {
  const workspaceId = selection.workspace.id
  const workbench = selection.workbench.workbench
  const projectId = selection.project.id
  const scope = useMemo<IntegrationScope>(
    () => ({ workspaceId, workbench, projectId }),
    [workspaceId, workbench, projectId],
  )
  const [state, setState] = useState<AssetViewState>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setState({ kind: 'loading' })
    void loadAssetView(scope, controller.signal).then((result) => {
      if (controller.signal.aborted || result.kind === 'cancelled') return
      if (result.kind === 'redirect') {
        router.replace(result.to)
        return
      }
      if (result.kind === 'error') {
        setState({ kind: 'error', error: result.error })
        return
      }
      setState(result.data)
    })
    return () => controller.abort()
  }, [attempt, router, scope])

  const retry = useCallback(() => {
    setState({ kind: 'loading' })
    setAttempt((value) => value + 1)
  }, [])

  return { state, retry }
}
