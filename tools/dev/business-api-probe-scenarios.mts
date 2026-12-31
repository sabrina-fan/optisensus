import {
  installFetch,
  type ProbeCall,
  type ProbeSession,
  type ProbeState,
} from './business-api-probe-runtime.mts'
import { createProbeState } from './business-api-probe-state.mts'
import { checkDownloads, probeEndpoint } from './business-api-probe-validation.mts'

async function runWorkspaceProbes(state: ProbeState) {
  await probeEndpoint(state, 'shared.workspace.readSession')
  await probeEndpoint(state, 'shared.workspace.readActor')
  await probeEndpoint(state, 'shared.workspace.readWorkbenchDetail', state.work, 'cy')
  const intent = state.modules.get('shared')!.projectIntent!.createProjectIntent!() as Record<
    string,
    ProbeCall
  >
  state.factories.set('shared.projectIntent.createProjectIntent', intent)
  for (const name of ['previous', 'updated'])
    await probeEndpoint(state, 'shared.projectIntent.createProjectIntent.submit', state.work, 'ic', name)
  intent.reset!()
  await checkDownloads(state)
  await probeEndpoint(state, 'shared.workspace.listWorkspaces', new AbortController().signal)
}

async function runDomainProbes(state: ProbeState) {
  for (const domain of ['ic', 'cy', 'jm']) {
    await probeEndpoint(state, 'shared.workspace.createProject', state.work, domain, 'synthetic-' + domain)
    state.factories.set(
      'shared.bundles.bundleClient',
      state.modules.get('shared')!.bundles!.bundleClient!(state.work, domain) as Record<string, ProbeCall>,
    )
    for (const method of ['list', 'detail', 'copy'])
      await probeEndpoint(state, 'shared.bundles.bundleClient.' + method, state.bundle, 'id')
    await probeEndpoint(
      state,
      'shared.bundles.bundleClient.save',
      { id: state.bundle, visibility: 'copy' },
      'title',
      {},
    )
    for (const key of ['model', 'key'])
      await probeEndpoint(state, 'shared.bundles.bundleClient.mediaURL', state.bundle, key)
  }
}

async function runAuthDiagnosticsProbes(state: ProbeState) {
  for (const method of ['signIn', 'forgotPassword', 'resetPassword', 'changePassword', 'signOut'])
    await probeEndpoint(state, 'shared.auth.' + method, 'synthetic', 'test')
  await probeEndpoint(state, 'shared.diagnostics.fetchStatus')
  await probeEndpoint(state, 'shared.diagnostics.requestProbe', new AbortController().signal)
}

async function runImageProbes(state: ProbeState) {
  await probeEndpoint(state, 'ic.image.fetchImageProjects', state.work)
  for (const name of ['fetchVideoModels', 'fetchVideoCreationModels'])
    await probeEndpoint(state, 'ic.video.' + name, state.work)
  await probeEndpoint(state, 'ic.image.lookupImageTask', state.work, 'p', {
    id: 'task',
    idempotencyKey: 'synthetic',
    snapshot: {
      lookupOnly: true,
      modelId: 'model',
      configVersion: 1,
      count: 1,
      references: [],
      prompt: 'synthetic',
    },
  })
  await probeEndpoint(state, 'ic.image.fetchImageAssets', state.work, 'p')
}

function previewRequest(state: ProbeState) {
  const preview = state.trace.at(-1)
  if (
    !preview ||
    preview.via !== 'url' ||
    preview.path !== '/api/ic/canvas/w/canvases/canvas/media/preview?version=1&nodeId=node'
  )
    throw new Error('画布预览地址不符')
  return preview
}

async function verifyOriginalProbe(state: ProbeState, previewPath: string) {
  const assetReference = {
    assetId: 'asset',
    versionId: 'v',
    referenceId: 'ref',
    versionLinkId: 'link',
  }
  const node = {
    id: 'node',
    type: 'image',
    metadata: { storageKey: 'key', assetReference },
  }
  const canvas = { id: 'canvas', version: 1, status: 'active', document: { nodes: [node] } }
  const signal = new AbortController().signal
  const stale = {
    ...node,
    metadata: { ...node.metadata, assetReference: { ...assetReference, versionId: 'older' } },
  }
  const before = state.trace.length
  const rejectedBeforeFetch: string[] = []
  for (const [label, saved, selected, src] of [
    ['画布版本', canvas, node, previewPath.replace('version=1', 'version=2')],
    ['节点地址', canvas, node, previewPath.replace('nodeId=node', 'nodeId=other')],
    ['工作空间', canvas, node, previewPath.replace('/canvas/w/', '/canvas/other/')],
    ['素材版本', canvas, stale, previewPath],
    ['节点类型', canvas, { ...node, type: 'video' }, previewPath],
    ['画布状态', { ...canvas, status: 'archived' }, node, previewPath],
  ] as const) {
    try {
      await probeEndpoint(state, state.verifyOriginal, saved, selected, src, signal, state.work)
    } catch (error) {
      if (state.trace.length !== before || !(error instanceof Error) || !error.message.includes('同版原件'))
        throw error
      rejectedBeforeFetch.push(label)
      continue
    }
    throw new Error('原件校验未阻断 ' + label)
  }
  await probeEndpoint(
    state,
    state.verifyOriginal,
    canvas,
    structuredClone(node),
    previewPath,
    signal,
    state.work,
  )
  if (state.trace.length !== before + 1) throw new Error('原件范围请求次数不符')
  state.trace[before]!.rejectedBeforeFetch = rejectedBeforeFetch
}

async function runCanvasProbes(state: ProbeState) {
  await probeEndpoint(state, 'ic.canvasMedia.previewBase', state.work, { id: 'canvas', version: 1 })
  const preview = previewRequest(state)
  state.canvasUrl = location.origin + preview.path
  await probeEndpoint(state, state.canvasDownload, state.canvasUrl, state.jpeg.length)
  await verifyOriginalProbe(state, preview.path)
  await probeEndpoint(state, state.remakeDetail, state.work, 'p', 'plan')
  const grant = {
    method: 'GET',
    purpose: 'transfer',
    url: state.grant,
    expiresAt: state.expiresAt,
    versionId: 'remake-v2',
    fileName: 'remake.zip',
    contentType: 'application/zip',
    bytes: 18,
    sha256: 'a'.repeat(64),
  }
  await probeEndpoint(state, 'ic.remakePlan.downloadRemakeGrant', grant, grant.versionId)
}

async function runClipboardProbes(state: ProbeState) {
  const source = { id: 'source', version: 3 }
  const target = { id: 'destination', version: 7 }
  await probeEndpoint(state, 'ic.canvasClipboard.copySelection', state.work, source, ['node-1'])
  const viewport = { x: 20, y: 60, k: 1.25, width: 1280, height: 720 }
  await probeEndpoint(
    state,
    'ic.canvasClipboard.pasteSelection',
    state.work,
    target,
    'cbc_' + 'A'.repeat(43),
    viewport,
  )
}

async function runJmStaticProbes(state: ProbeState) {
  await probeEndpoint(state, 'jm.presets.jmPresetClient.mediaURL', state.bundle, 'key')
  for (const method of ['trash', 'create', 'rename', 'remove', 'restore', 'setDefault', 'preview'])
    await probeEndpoint(state, 'jm.library.libraryApi.' + method, 'lib', 'person', 'p', false)
}

async function runNarrationProbes(state: ProbeState) {
  const narration = state.modules.get('jm')!.narration!
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state.actor))
  const fingerprint = Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('')
  state.session = narration.openNarrationSession!(state.work, 'p', fingerprint, (reason: string) =>
    state.losses.push(reason),
  ) as ProbeSession
  const api = narration.createNarrationApi!(state.work, 'p') as Record<string, ProbeCall>
  state.factories.set('jm.narration.createNarrationApi', api)
  await probeEndpoint(state, state.load)
  const task = { workspaceId: state.work, projectId: 'p', taskId: 't' }
  await probeEndpoint(state, 'jm.downloads.downloadFinalComposition', task, 'c')
  await probeEndpoint(state, 'jm.downloads.downloadSegmentArchive', task, 1, 1)
  await probeEndpoint(state, 'jm.downloads.prepareRoundMediaDownload', {
    ...task,
    round: { roundKey: 'r' },
    download: { kind: 'full_video' },
  })
  return api
}

async function runVisionAndModelsProbes(state: ProbeState) {
  const vision = state.modules.get('cy')!.referenceProposal!.referenceBasePath!(state.work, 'p')
  await probeEndpoint(state, 'cy.referenceProposal.visionRequest', vision, '')
  await probeEndpoint(state, 'cy.referenceProposal.visionRequest', vision, '/id/frames')
  await probeEndpoint(state, 'cy.referenceProposal.visionRequest', vision, '', {})
  for (const domain of ['ic', 'cy']) {
    const models = state.modules.get('shared')!.models!.modelSettingsBase!(state.work, domain)
    for (const purpose of [undefined, 'speech.transcribe', 'style.propose', 'text.generate'])
      await probeEndpoint(state, 'shared.models.fetchModelCapabilities', models, purpose)
  }
}

async function runSoundCatalogProbes(state: ProbeState) {
  const base = state.modules.get('cy')!.bookStudio!.bookStudioBasePath!(state.work)
  await probeEndpoint(state, 'cy.bookCreation.getStudioCreationCatalog', base, 'book-1')
  await probeEndpoint(state, 'cy.bookCreation.refreshStudioSoundCatalog', base, 'book-1')
  await probeEndpoint(state, 'cy.bookBatch.stopStudioCreationRun', base, 'book-1', 'bcr_1')
}

async function runProjectHistoryProbes(state: ProbeState) {
  const base = state.modules.get('cy')!.projectHistory!.projectHistoryBasePath!(state.work, 'p')
  const { signal } = new AbortController()
  await probeEndpoint(state, 'cy.projectHistory.fetchProjectHistoryTasks', base, signal)
  for (const kind of ['edit', 'book']) {
    const task = { kind, id: 'task-1', version: 5, updatedAt: '2026-12-01T00:00:00Z' }
    for (const action of ['close', 'reopen', 'delete'])
      await probeEndpoint(state, 'cy.projectHistory.' + action + 'ProjectHistoryTask', base, task, signal)
  }
  await probeEndpoint(state, 'cy.projectHistory.fetchProjectHistoryFullText', base, 'item', 7, signal)
}

async function runFrameStudioProbes(state: ProbeState) {
  const base = state.modules.get('cy')!.frameJobs!.frameJobsBasePath!(state.work, 'p')
  await probeEndpoint(state, 'cy.frameStudio.studioSourceVideoUrl', base, 'v')
  for (const renew of [false, true])
    await probeEndpoint(state, 'cy.frameStudio.getStudioUpload', base, 'u', renew)
}

async function runReferenceUploadProbes(state: ProbeState) {
  for (const url of ['https://proxy.test/part', state.grant]) {
    await probeEndpoint(
      state,
      'shared.upload.sendUploadPart',
      { url, method: 'PUT', expiresAt: state.expiresAt },
      1,
      'video/mp4',
      new Blob(['abc']),
    )
    state.uploadUrl = url
    state.client = state.reference
    const previous = state.trace.length
    const run = state.modules.get('jm')!.references!.createReferenceUploadAction!({
      workspaceId: state.work,
      projectId: 'p',
      taskId: 't',
      role: 'product',
      expectedVersion: 11,
      crop: null,
      trim: null,
      file: new File(['abc'], 'synthetic.mp4', { type: 'video/mp4' }),
    }) as () => Promise<unknown>
    await Promise.allSettled([run(), run()])
    const batch = state.trace.slice(previous).filter((r) => r.client !== state.accountCheck)
    if (state.trace.length - previous - batch.length !== 3) throw new Error('参考上传账号复核次数不符')
    const expected = url === state.grant ? 'POST POST PUT POST POST' : 'POST PUT POST'
    if (batch.map((r) => r.method).join(' ') !== expected || batch.at(-1)?.value !== '11')
      throw new Error('参考上传参数或次数不符 ' + JSON.stringify(batch))
  }
}

function assertSessionChanged(
  changed: PromiseSettledResult<void>[],
  losses: string[],
  traceLength: number,
  before: number,
) {
  if (changed[0]?.status !== 'rejected' || losses.join() !== 'changed' || traceLength !== before + 1)
    throw new Error('切换账号未撤销旧会话')
}

function isStaleRejection(result: PromiseSettledResult<unknown>) {
  return (
    result.status === 'rejected' &&
    result.reason instanceof Error &&
    result.reason.message.includes('会话已结束')
  )
}

function assertStaleRejections(stale: PromiseSettledResult<unknown>[], traceLength: number, before: number) {
  if (stale.some((r) => !isStaleRejection(r)) || traceLength !== before + 1)
    throw new Error('切换账号后旧实例读写未按会话失效拒绝')
}

async function runSessionSwitchProbe(state: ProbeState, api: Record<string, ProbeCall>) {
  const form = {
    ...(state.modules.get('jm')!.form!.emptyNarrationForm!() as object),
    name: '切号前合成任务',
    budgetCny: '1',
  }
  state.actor = 'other'
  state.client = state.accountCheck
  const before = state.trace.length
  const changed = await Promise.allSettled([state.session!.check()])
  assertSessionChanged(changed, state.losses, state.trace.length, before)
  const stale = await Promise.allSettled([api.list!(), api.save!(null, form, [])])
  assertStaleRejections(stale, state.trace.length, before)
  state.trace[before]!.rejectedBeforeFetch = ['旧账号列表', '旧账号新建']
  return state.trace
}

async function executeProbe() {
  const state = await createProbeState()
  installFetch(state)
  try {
    await runWorkspaceProbes(state)
    await runDomainProbes(state)
    await runAuthDiagnosticsProbes(state)
    await runImageProbes(state)
    await runCanvasProbes(state)
    await runClipboardProbes(state)
    await runJmStaticProbes(state)
    const api = await runNarrationProbes(state)
    await runVisionAndModelsProbes(state)
    await runProjectHistoryProbes(state)
    await runSoundCatalogProbes(state)
    await runFrameStudioProbes(state)
    await runReferenceUploadProbes(state)
    return await runSessionSwitchProbe(state, api)
  } finally {
    state.session?.release()
    window.fetch = state.original
  }
}

export const probeScenarios = [
  runWorkspaceProbes,
  runDomainProbes,
  runAuthDiagnosticsProbes,
  runImageProbes,
  previewRequest,
  verifyOriginalProbe,
  runCanvasProbes,
  runClipboardProbes,
  runJmStaticProbes,
  runNarrationProbes,
  runVisionAndModelsProbes,
  runProjectHistoryProbes,
  runSoundCatalogProbes,
  runFrameStudioProbes,
  runReferenceUploadProbes,
  assertSessionChanged,
  isStaleRejection,
  assertStaleRejections,
  runSessionSwitchProbe,
  executeProbe,
] as const
