'use client'

import { useCallback } from 'react'
import { fetchScriptExample } from '../../../../../../lib/script-video-client.ts'
import type {
  ScriptRowSetting,
  ScriptSettings,
  ScriptVideoQuality,
} from '../../../../../../lib/script-video-types.ts'
import {
  detailChangesOf,
  draftRowSettingsPatch,
  draftSettingsPatch,
  fetchCopyBundle,
  fetchInitialResources,
  scriptVideoErrorMessage,
  type ScriptVideoPatch,
  type ScriptVideoState,
} from './use-script-video-state-model.ts'
import type {
  OperationToken,
  RequestToken,
  ScriptVideoRequestScope,
} from './use-script-video-request-scope.ts'

type ScriptVideoCommit = (
  scope: number,
  changes: Partial<ScriptVideoState> | ((previous: ScriptVideoState) => ScriptVideoState),
) => boolean

type ScriptVideoStateRef = { current: ScriptVideoState }

type LoadContext = {
  base: string
  requests: ScriptVideoRequestScope
  commit: ScriptVideoCommit
  stateRef: ScriptVideoStateRef
}

async function loadInitialExample(
  context: LoadContext,
  loadToken: RequestToken,
  exampleId: string,
): Promise<void> {
  const exampleToken = context.requests.nextExample()
  const example = await fetchScriptExample(context.base, exampleId)
  if (
    !context.requests.isLatestLoad(loadToken) ||
    !context.requests.isLatestExample(exampleToken) ||
    context.stateRef.current.selectedExampleId !== exampleId
  )
    return
  context.commit(loadToken.scope, { exampleDetail: example, exampleLoading: false })
}

async function loadInitialCopy(context: LoadContext, loadToken: RequestToken, copyId: string) {
  const copyToken = context.requests.nextCopy()
  const bundle = await fetchCopyBundle(context.base, copyId)
  if (
    !context.requests.isLatestLoad(loadToken) ||
    !context.requests.isLatestCopy(copyToken) ||
    context.stateRef.current.selectedCopyId !== copyId
  )
    return
  context.commit(loadToken.scope, {
    ...detailChangesOf(bundle.detail),
    archives: bundle.archives,
    grants: {},
    activeBoard: null,
  })
}

function initialSelection(resources: Awaited<ReturnType<typeof fetchInitialResources>>) {
  return {
    firstExample: resources.examples[0]?.exampleId ?? null,
    firstCopy: resources.copies[0]?.copyId ?? null,
  }
}

async function performScriptVideoLoad(context: LoadContext): Promise<void> {
  const token = context.requests.nextLoad()
  const scope = token.scope
  if (!context.requests.isScopeCurrent(scope)) return
  context.commit(scope, { loading: true, loadError: null })
  try {
    const resources = await fetchInitialResources(context.base)
    if (!context.requests.isLatestLoad(token)) return
    const { firstExample, firstCopy } = initialSelection(resources)
    context.commit(scope, {
      ...resources,
      selectedExampleId: firstExample,
      selectedCopyId: firstCopy,
      exampleDetail: null,
      exampleLoading: false,
      error: null,
      errorCode: null,
      notice: null,
    })
    if (firstExample) await loadInitialExample(context, token, firstExample)
    if (firstCopy) await loadInitialCopy(context, token, firstCopy)
    if (context.requests.isLatestLoad(token)) context.commit(scope, { loading: false })
  } catch (cause) {
    if (context.requests.isLatestLoad(token)) {
      context.commit(scope, {
        loading: false,
        loadError: scriptVideoErrorMessage(cause, '脚本视频加载失败'),
      })
    }
  }
}

export function useScriptVideoLoad(
  base: string,
  requests: ScriptVideoRequestScope,
  commit: ScriptVideoCommit,
  stateRef: ScriptVideoStateRef,
) {
  return useCallback(
    () => performScriptVideoLoad({ base, requests, commit, stateRef }),
    [base, commit, requests, stateRef],
  )
}

function isCurrentExample(
  requests: ScriptVideoRequestScope,
  token: RequestToken,
  exampleId: string,
  stateRef: ScriptVideoStateRef,
): boolean {
  return requests.isLatestExample(token) && stateRef.current.selectedExampleId === exampleId
}

export function useScriptVideoExampleSelection(
  base: string,
  requests: ScriptVideoRequestScope,
  commit: ScriptVideoCommit,
  stateRef: ScriptVideoStateRef,
) {
  return useCallback(
    async (exampleId: string) => {
      const token = requests.nextExample()
      const scope = token.scope
      if (!requests.isScopeCurrent(scope)) return
      commit(scope, {
        selectedExampleId: exampleId,
        exampleDetail: null,
        exampleLoading: true,
        error: null,
      })
      try {
        const exampleDetail = await fetchScriptExample(base, exampleId)
        if (!isCurrentExample(requests, token, exampleId, stateRef)) return
        commit(scope, { exampleDetail, exampleLoading: false })
      } catch (cause) {
        if (!isCurrentExample(requests, token, exampleId, stateRef)) return
        commit(scope, {
          exampleLoading: false,
          error: scriptVideoErrorMessage(cause, '示例详情加载失败'),
          errorCode: '',
        })
      }
    },
    [base, commit, requests, stateRef],
  )
}

function isCurrentSelection(
  requests: ScriptVideoRequestScope,
  token: RequestToken,
  copyId: string,
  stateRef: ScriptVideoStateRef,
): boolean {
  return requests.isLatestCopy(token) && stateRef.current.selectedCopyId === copyId
}

export function useScriptVideoCopySelection(
  base: string,
  requests: ScriptVideoRequestScope,
  commit: ScriptVideoCommit,
  stateRef: ScriptVideoStateRef,
) {
  return useCallback(
    async (copyId: string) => {
      if (requests.hasOperation()) return
      const token = requests.nextCopy()
      const scope = token.scope
      if (!requests.isScopeCurrent(scope)) return
      commit(scope, {
        selectedCopyId: copyId,
        detail: null,
        draft: null,
        previewGraph: null,
        previewIsDraft: false,
        renders: [],
        archives: {},
        grants: {},
        activeBoard: null,
        error: null,
        errorCode: null,
        notice: null,
      })
      try {
        const bundle = await fetchCopyBundle(base, copyId)
        if (!isCurrentSelection(requests, token, copyId, stateRef)) return
        commit(scope, { ...detailChangesOf(bundle.detail), archives: bundle.archives })
      } catch (cause) {
        if (!isCurrentSelection(requests, token, copyId, stateRef)) return
        commit(scope, {
          error: scriptVideoErrorMessage(cause, '脚本副本加载失败'),
          errorCode: '',
        })
      }
    },
    [base, commit, requests, stateRef],
  )
}

function isCurrentRefresh(
  requests: ScriptVideoRequestScope,
  operation: OperationToken,
  copyToken: RequestToken,
  copyId: string,
  stateRef: ScriptVideoStateRef,
): boolean {
  return (
    requests.isOperationActive(operation) &&
    requests.isLatestCopy(copyToken) &&
    stateRef.current.selectedCopyId === copyId
  )
}

export function useScriptVideoRefresh(
  base: string,
  requests: ScriptVideoRequestScope,
  commit: ScriptVideoCommit,
  stateRef: ScriptVideoStateRef,
) {
  return useCallback(async () => {
    const copyId = stateRef.current.selectedCopyId
    if (!copyId) return
    const token = requests.beginOperation('refresh')
    if (!token) return
    const copyToken = requests.nextCopy()
    const scope = token.scope
    commit(scope, { busy: 'refresh', error: null, errorCode: null, notice: null })
    try {
      const bundle = await fetchCopyBundle(base, copyId)
      if (!isCurrentRefresh(requests, token, copyToken, copyId, stateRef)) return
      commit(scope, {
        ...detailChangesOf(bundle.detail),
        archives: bundle.archives,
        activeBoard: null,
        busy: null,
        notice: `已刷新副本到 v${bundle.detail.copy.latestVersion}`,
      })
    } catch (cause) {
      if (!isCurrentRefresh(requests, token, copyToken, copyId, stateRef)) return
      commit(scope, {
        busy: null,
        error: scriptVideoErrorMessage(cause, '刷新脚本副本失败'),
        errorCode: '',
      })
    } finally {
      if (requests.isOperationActive(token)) {
        if (stateRef.current.busy === 'refresh') commit(scope, { busy: null })
        requests.finishOperation(token)
      }
    }
  }, [base, commit, requests, stateRef])
}

export function useScriptVideoDraftSetters(patch: ScriptVideoPatch) {
  const setName = useCallback(
    (name: string) => {
      patch((previous) => (previous.draft ? { ...previous, draft: { ...previous.draft, name } } : previous))
    },
    [patch],
  )
  const setScriptsText = useCallback(
    (scriptsText: string) => {
      patch((previous) =>
        previous.draft
          ? {
              ...previous,
              draft: { ...previous.draft, scriptsText, rowSettings: [] },
              previewGraph: null,
              previewIsDraft: false,
            }
          : previous,
      )
    },
    [patch],
  )
  const setSettings = useCallback(
    (changes: Partial<ScriptSettings>) => {
      patch((previous) =>
        previous.draft ? { ...previous, draft: draftSettingsPatch(previous.draft, changes) } : previous,
      )
    },
    [patch],
  )
  const setRowSetting = useCallback(
    (index: number, changes: ScriptRowSetting) => {
      patch((previous) =>
        previous.draft
          ? { ...previous, draft: draftRowSettingsPatch(previous.draft, index, changes) }
          : previous,
      )
    },
    [patch],
  )
  const setQuality = useCallback(
    (videoQuality: ScriptVideoQuality) => {
      setSettings({ videoQuality })
    },
    [setSettings],
  )
  return { setName, setScriptsText, setSettings, setRowSetting, setQuality }
}
