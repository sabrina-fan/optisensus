import { confirmPopost } from '../../../../../../lib/ic-dub.ts'
import type { Dispatch, SetStateAction } from 'react'
import {
  createPopostDownloadGrant,
  createPopostProject,
  createPopostRender,
  fetchPlaybackBlob,
  fetchPopostDetail,
  fetchPopostProjects,
  parseErrorText,
  retryPopostRender,
  updatePopostProject,
} from '../../../../../../lib/popost-client.ts'
import {
  createInputOf,
  draftOfDetail,
  formatBytes,
  manifestFacts,
  patchInputOf,
  requestKeyOf,
  shortDigest,
} from '../../../../../../lib/popost-model.ts'
import type {
  PopostDraft,
  PopostEngineId,
  PopostRender,
  PopostScene,
  PopostSpec,
  PopostVoice,
} from '../../../../../../lib/popost-types.ts'
import { latestInspectable, mergedRender, type PopostWorkspaceState } from './popost-workspace-state.ts'

export type PopostWorkspaceCore = {
  base: string
  state: PopostWorkspaceState
  stateRef: { current: PopostWorkspaceState }
  setState: Dispatch<SetStateAction<PopostWorkspaceState>>
  createKey: { current: string }
  previewUrlRef: { current: string | null }
  run: (label: string, task: () => Promise<string>) => Promise<boolean>
}

async function openProjectAction(core: PopostWorkspaceCore, popostId: string): Promise<void> {
  core.setState((current) => ({
    ...current,
    action: { state: 'running', label: '打开工程', message: '正在打开工程…', code: null },
    detail: null,
    mutedChoice: null,
    previewUrl: null,
    previewRenderId: null,
    inspectRenderId: null,
    grant: null,
    error: null,
  }))
  try {
    const detail = await fetchPopostDetail(core.base, popostId)
    core.setState((current) => ({
      ...current,
      detail,
      action: {
        state: 'succeeded',
        label: '打开工程',
        message: '已打开工程「' + detail.project.name + '」',
        code: null,
      },
      transfer: null,
      draft: draftOfDetail(detail),
      inspectRenderId: latestInspectable(detail),
    }))
  } catch (error) {
    const { code, message } = parseErrorText(error)
    core.setState((current) => ({
      ...current,
      action: { state: 'failed', label: '打开工程', message, code },
    }))
  }
}

function createProjectAction(core: PopostWorkspaceCore): Promise<boolean> {
  return core.run('创建工程', async () => {
    const current = core.stateRef.current
    const result = await createPopostProject(core.base, createInputOf(current.draft, core.createKey.current))
    let warning = ''
    try {
      current.transfer?.clear()
    } catch {
      warning = '本地交接草稿未能清除。'
    }
    core.createKey.current = requestKeyOf('create')
    core.setState((prev) => ({
      ...prev,
      projects: [
        result.project,
        ...prev.projects.filter((item) => item.popostId !== result.project.popostId),
      ],
      transfer: null,
      error: warning || null,
      detail: result,
      draft: draftOfDetail(result),
      previewUrl: null,
      previewRenderId: null,
      inspectRenderId: null,
      grant: null,
    }))
    try {
      const projects = await fetchPopostProjects(core.base)
      core.setState((prev) => ({ ...prev, projects }))
    } catch {
      core.setState((prev) => ({ ...prev, error: '工程已保存，列表刷新失败，请重新加载。' + warning }))
    }
    return result.reused
      ? `已复用工程「${result.project.name}」v${result.project.latestVersion}`
      : `已创建工程「${result.project.name}」v1，快照 ${shortDigest(result.version.snapshotDigest, 12)}`
  })
}

function saveProjectAction(core: PopostWorkspaceCore): Promise<boolean> {
  return core.run('保存新版本', async () => {
    const current = core.stateRef.current
    if (!current.detail) throw new Error('请先创建或选择场景工程')
    const detail = await updatePopostProject(
      core.base,
      current.detail.project.popostId,
      patchInputOf(current.detail, current.draft),
    )
    const projects = await fetchPopostProjects(core.base)
    core.setState((prev) => ({ ...prev, projects, detail, draft: draftOfDetail(detail) }))
    return `已保存 v${detail.project.latestVersion}，快照摘要 ${shortDigest(detail.version.snapshotDigest, 12)}`
  })
}

function refreshDetailAction(core: PopostWorkspaceCore): Promise<boolean> {
  return core.run('刷新工程', async () => {
    const current = core.stateRef.current
    if (!current.detail) throw new Error('请先创建或选择场景工程')
    const detail = await fetchPopostDetail(core.base, current.detail.project.popostId)
    core.setState((prev) => ({
      ...prev,
      detail,
      draft: draftOfDetail(detail),
      inspectRenderId: prev.inspectRenderId ?? latestInspectable(detail),
    }))
    return `已刷新到 v${detail.project.latestVersion}`
  })
}

async function loadPreviewUrl(core: PopostWorkspaceCore, render: PopostRender): Promise<void> {
  const url = render.playback?.url
  if (!url) return
  try {
    const blobUrl = await fetchPlaybackBlob(url)
    if (core.previewUrlRef.current && core.previewUrlRef.current !== blobUrl) {
      URL.revokeObjectURL(core.previewUrlRef.current)
    }
    core.previewUrlRef.current = blobUrl
    core.setState((prev) => ({ ...prev, previewUrl: blobUrl }))
  } catch {
    // 预览读取失败保留占位，不阻断渲染记录核对。
  }
}

function createPreviewAction(core: PopostWorkspaceCore): Promise<boolean> {
  return core.run('生成预览', async () => {
    const current = core.stateRef.current
    if (!current.detail) throw new Error('请先创建或选择场景工程')
    const popostId = current.detail.project.popostId
    const result = await createPopostRender(core.base, popostId, 'preview', {
      requestKey: requestKeyOf('preview'),
      engine: current.engine,
      version: current.detail.version.version,
    })
    const detail = await fetchPopostDetail(core.base, popostId)
    const render = mergedRender(detail, result.render)
    core.setState((prev) => ({
      ...prev,
      detail,
      previewRenderId: render.renderId,
      inspectRenderId: render.renderId,
      grant: null,
    }))
    await loadPreviewUrl(core, render)
    const facts = manifestFacts(render.manifest)
    return `预览完成（${render.engine}），${facts.scenes.length} 个镜头 ${facts.frames} 帧 / ${facts.durationSeconds} 秒`
  })
}

function createRenderAction(core: PopostWorkspaceCore): Promise<boolean> {
  return core.run('整片渲染', async () => {
    const current = core.stateRef.current
    if (!current.detail) throw new Error('请先创建或选择场景工程')
    const popostId = current.detail.project.popostId
    const result = await createPopostRender(core.base, popostId, 'render', {
      requestKey: requestKeyOf('render'),
      engine: current.engine,
      version: current.detail.version.version,
    })
    const detail = await fetchPopostDetail(core.base, popostId)
    const render = mergedRender(detail, result.render)
    core.setState((prev) => ({
      ...prev,
      detail,
      inspectRenderId: render.renderId,
      grant: null,
    }))
    return `整片渲染完成（${render.engine}）v${render.version}，成片摘要 ${shortDigest(render.outputSha256, 12)} · ${formatBytes(render.outputBytes)}`
  })
}

function retryRenderAction(core: PopostWorkspaceCore, renderId: string): Promise<boolean> {
  return core.run('重试渲染', async () => {
    const current = core.stateRef.current
    if (!current.detail) throw new Error('请先创建或选择场景工程')
    const popostId = current.detail.project.popostId
    const previous = current.detail.renders.find((entry) => entry.renderId === renderId)
    if (!previous) throw new Error('找不到待重试的渲染记录，请刷新工程。')
    const render = await retryPopostRender(core.base, popostId, previous)
    const detail = await fetchPopostDetail(core.base, popostId)
    core.setState((prev) => ({
      ...prev,
      detail,
      inspectRenderId: renderId,
      grant: null,
    }))
    return `重试成功（第 ${render.attempt} 次尝试），成片摘要 ${shortDigest(render.outputSha256, 12)}`
  })
}

function requestGrantAction(core: PopostWorkspaceCore, renderId: string): Promise<boolean> {
  return core.run('申请下载授权', async () => {
    const current = core.stateRef.current
    if (!current.detail) throw new Error('请先创建或选择场景工程')
    const grant = await createPopostDownloadGrant(core.base, current.detail.project.popostId, renderId)
    core.setState((prev) => ({ ...prev, grant: { renderId, grant } }))
    return `已签发下载授权 ${grant.fileName}（${formatBytes(grant.bytes)}，sha256 ${shortDigest(grant.sha256, 12)}）`
  })
}

function defaultFirstScene(): PopostScene {
  return {
    heading: '开场',
    body: '第一镜上传配音',
    narration: null,
    seconds: 1,
    visualVersionId: null,
    audioVersionId: null,
  }
}

function patchScene(spec: PopostSpec, index: number, patch: Partial<PopostScene>): PopostSpec {
  const scenes = spec.scenes.map((scene, position) => (position === index ? { ...scene, ...patch } : scene))
  return { ...spec, scenes }
}

function sceneAction(core: PopostWorkspaceCore, mutate: (spec: PopostSpec) => PopostSpec): void {
  core.setState((current) => {
    const spec = mutate(current.draft.spec)
    return { ...current, draft: { ...current.draft, spec } }
  })
}

// The last choice belongs to this editor only. It must never enter a muted snapshot or handoff.
function toggleNarration(core: PopostWorkspaceCore, enabled: boolean) {
  core.setState((current) => {
    const { draft } = current
    const { voice } = draft.spec
    if (enabled === voice.enabled) return current
    const choice = enabled ? current.mutedChoice : { voice: null, profileKey: null }
    const next = { ...voice, ...choice, enabled }
    return {
      ...current,
      mutedChoice: enabled ? null : { voice: voice.voice, profileKey: voice.profileKey },
      draft: { ...draft, spec: { ...draft.spec, voice: next } },
    }
  })
}

function importDraft(core: PopostWorkspaceCore, draft: PopostDraft) {
  core.createKey.current = requestKeyOf('create')
  if (core.previewUrlRef.current) URL.revokeObjectURL(core.previewUrlRef.current)
  core.previewUrlRef.current = null
  core.setState((current) => ({
    ...current,
    detail: null,
    mutedChoice: null,
    draft,
    previewUrl: null,
    previewRenderId: null,
    grant: null,
    inspectRenderId: null,
    action: {
      state: 'succeeded',
      label: '导入工程',
      message: '已导入分镜草稿，请创建工程保存。',
      code: null,
    },
  }))
}

export function createPopostActions(core: PopostWorkspaceCore) {
  function confirmVersion(version?: number) {
    const spec = core.state.detail?.version.spec
    if (!spec) return false
    if (version !== undefined && version !== core.state.detail?.version.version)
      return window.confirm('重试历史版本可能产生检测、分离和旁白费用，确认继续？')
    return confirmPopost(spec)
  }
  return {
    importDraft: (draft: PopostDraft) => importDraft(core, draft),
    openProject: (popostId: string) => openProjectAction(core, popostId),
    createProject: () => createProjectAction(core),
    saveProject: () => saveProjectAction(core),
    refreshDetail: () => refreshDetailAction(core),
    createPreview: () => (confirmVersion() ? createPreviewAction(core) : Promise.resolve(false)),
    createRender: () => (confirmVersion() ? createRenderAction(core) : Promise.resolve(false)),
    retryRender: (renderId: string) =>
      confirmVersion(core.state.detail?.renders.find((r) => r.renderId === renderId)?.version)
        ? retryRenderAction(core, renderId)
        : Promise.resolve(false),
    requestGrant: (renderId: string) => requestGrantAction(core, renderId),
    selectEngine: (engine: PopostEngineId) => core.setState((current) => ({ ...current, engine })),
    selectRender: (renderId: string) =>
      core.setState((current) => ({ ...current, inspectRenderId: renderId })),
    renameProject: (name: string) =>
      core.setState((current) => ({ ...current, draft: { ...current.draft, name } })),
    updateDub: (dub: PopostSpec['dub']) =>
      sceneAction(core, (spec) => {
        const next = { ...spec }
        if (dub) next.dub = dub
        else delete next.dub
        return next
      }),
    updateSpec: (patch: Partial<PopostSpec>) =>
      sceneAction(core, (spec) => {
        const next = { ...spec, ...patch }
        if (next.format === 'graphic') delete next.dub
        return next
      }),
    toggleNarration: (enabled: boolean) => toggleNarration(core, enabled),
    updateVoice: (patch: Partial<PopostVoice>) =>
      sceneAction(core, (spec) => ({ ...spec, voice: { ...spec.voice, ...patch } })),
    updateScene: (index: number, patch: Partial<PopostScene>) =>
      sceneAction(core, (spec) => patchScene(spec, index, patch)),
    addScene: () =>
      sceneAction(core, (spec) =>
        spec.scenes.length >= 12 ? spec : { ...spec, scenes: [...spec.scenes, defaultFirstScene()] },
      ),
    removeScene: (index: number) =>
      sceneAction(core, (spec) =>
        spec.scenes.length <= 1
          ? spec
          : { ...spec, scenes: spec.scenes.filter((_, position) => position !== index) },
      ),
  }
}
