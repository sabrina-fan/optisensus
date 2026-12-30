import { type ProbeCall, type ProbeState, type RequestEvidence } from './business-api-probe-runtime.mts'

type ProbeInfo = { key: string; call: ProbeCall; before: number }
type ProbeResult = ProbeInfo & { result: unknown }
type DownloadContext = {
  ctrl: AbortController
  downloads: Record<string, ProbeCall>
  clicks: HTMLAnchorElement[]
  cleanup: () => void
}
type HistoryFile = {
  assetId: string
  versionId: string
  contentType: string
  byteSize: number
  fileName: string
}
type Validator = (state: ProbeState, batch: RequestEvidence[], result: unknown, args: unknown[]) => void

function moduleCall(state: ProbeState, domain: string, group: string, name: string) {
  const module = state.modules.get(domain)
  if (!module) return undefined
  const api = module[group]
  if (!api) return undefined
  return api[name]
}

function factoryCall(state: ProbeState, prefix: string, member: string) {
  const factory = state.factories.get(prefix)
  if (!factory) return undefined
  return factory[member]
}

function resolveProbeCall(state: ProbeState, key: string): ProbeInfo {
  const [domain = '', group = '', name = '', member] = key.split('.')
  const fn = moduleCall(state, domain, group, name)
  if (!fn) throw new Error(key)
  state.client = key
  const before = state.trace.length
  let call = fn
  if (member) {
    const prefix = domain + '.' + group + '.' + name
    if (!state.factories.has(prefix))
      state.factories.set(prefix, fn(state.work, 'jm') as Record<string, ProbeCall>)
    const method = factoryCall(state, prefix, member)
    if (!method) throw new Error(key)
    call = method
  }
  return { key, call, before }
}

function shouldRethrow(state: ProbeState, key: string, before: number) {
  return (
    before === state.trace.length ||
    key === 'shared.upload.sendUploadPart' ||
    key === state.canvasDownload ||
    key === state.verifyOriginal ||
    key === state.load ||
    key.startsWith('jm.downloads.')
  )
}

async function callProbe(state: ProbeState, key: string, args: unknown[]) {
  const info = resolveProbeCall(state, key)
  let result: unknown
  try {
    result = await info.call(...args)
  } catch (error) {
    if (shouldRethrow(state, key, info.before)) throw error
  }
  if (typeof result === 'string' && result.startsWith('/'))
    state.trace.push({
      client: state.client,
      method: 'GET',
      via: 'url',
      path: result + (result.endsWith('&nodeId=') ? 'node' : ''),
    })
  if (info.before === state.trace.length) throw new Error('未观察到请求 ' + key)
  return { ...info, result }
}

function expectedAccountChecks(state: ProbeState, key: string) {
  if (key === state.load) return 1
  return key.startsWith('jm.downloads.') ? 2 : 0
}

function validateRemakeResult(state: ProbeState, batch: RequestEvidence[], result: unknown) {
  const run = (result as { value: { runs: { playback: typeof state.playback }[] } }).value.runs[0]
  if (
    batch.length !== 1 ||
    batch[0]?.method !== 'GET' ||
    run?.playback.url !== state.playback.url ||
    run.playback.method !== 'GET'
  )
    throw new Error('复刻详情预览授权不符')
  batch[0].value = 'runs[].playback.url'
}

function validateCanvasDownload(state: ProbeState, batch: RequestEvidence[], result: unknown) {
  const entry = result as { data: Uint8Array; ext: string }
  if (
    batch.length !== 1 ||
    entry.ext !== 'jpg' ||
    !(entry.data instanceof Uint8Array) ||
    entry.data.join() !== state.jpeg.join()
  )
    throw new Error('画布取件产物不符')
  batch[0]!.bytes = entry.data.length
}

function validateProjectIntent(
  _state: ProbeState,
  batch: RequestEvidence[],
  result: unknown,
  args: unknown[],
) {
  if (
    batch.length !== 2 ||
    batch[0]?.method !== 'GET' ||
    batch[1]?.method !== 'POST' ||
    batch[1].value !== args[2] ||
    (result as { id?: string }).id !== 'prj_synthetic'
  )
    throw new Error('项目写入参数、次数或回执不符')
}

async function validateDownloads(_state: ProbeState, key: string, batch: RequestEvidence[], result: unknown) {
  const blob = result instanceof Blob ? result : (result as { blob: Blob }).blob
  if (batch.length !== 2 || (await blob.text()) !== 'synthetic-download')
    throw new Error('授权下载产物不符 ' + key)
  batch[1]!.bytes = blob.size
}

function validateUploadPart(state: ProbeState, batch: RequestEvidence[], args: unknown[]) {
  const expected = (args[0] as { url: string }).url === state.grant ? 'POST PUT POST' : 'PUT'
  if (batch.map((r) => r.method).join(' ') !== expected) throw new Error('分片请求次数或顺序不符')
}

async function validateSpecialResult(
  state: ProbeState,
  key: string,
  batch: RequestEvidence[],
  result: unknown,
  args: unknown[],
) {
  const validators = new Map<string, Validator>([
    [state.remakeDetail, validateRemakeResult],
    [state.canvasDownload, validateCanvasDownload],
    ['shared.projectIntent.createProjectIntent.submit', validateProjectIntent],
  ])
  const validate = validators.get(key)
  if (validate) return validate(state, batch, result, args)
  if (key.startsWith('jm.downloads.')) return validateDownloads(state, key, batch, result)
  if (key === 'shared.upload.sendUploadPart') return validateUploadPart(state, batch, args)
  if (batch.length !== (key === state.load ? 3 : 1)) throw new Error('请求次数不符 ' + key)
}

async function validateProbeResult(state: ProbeState, probe: ProbeResult, args: unknown[]) {
  const batch = state.trace.slice(probe.before).filter((r) => r.client !== state.accountCheck)
  const checks = state.trace.length - probe.before - batch.length
  if (checks !== expectedAccountChecks(state, probe.key))
    throw new Error('口播账号复核次数不符 ' + probe.key + ' ' + checks)
  await validateSpecialResult(state, probe.key, batch, probe.result, args)
  if (probe.key === 'shared.workspace.createProject' && batch[0]?.value !== args[2])
    throw new Error('项目名不符')
}

export async function probeEndpoint(state: ProbeState, key: string, ...args: unknown[]) {
  const result = await callProbe(state, key, args)
  await validateProbeResult(state, result, args)
}

function createDownloadContext(state: ProbeState): DownloadContext {
  const base = '/api/workbench/workspaces/w/workbenches/cy/projects/p/deliveries'
  const ctrl = new AbortController()
  const downloads = state.modules.get('shared')!.delivery!.createDeliveryDownloads!(
    base,
    ctrl.signal,
  ) as Record<string, ProbeCall>
  const clicks: HTMLAnchorElement[] = []
  function capture(event: MouseEvent) {
    if (event.target instanceof HTMLAnchorElement) {
      event.preventDefault()
      clicks.push(event.target)
    }
  }
  document.addEventListener('click', capture, true)
  Date.now = () => state.virtualNow
  function cleanup() {
    Date.now = state.clock
    document.removeEventListener('click', capture, true)
    ctrl.abort()
  }
  return { ctrl, downloads, clicks, cleanup }
}

function checkHistoryBatch(
  batch: RequestEvidence[],
  link: HTMLAnchorElement | undefined,
  file: HistoryFile,
  clicks: HTMLAnchorElement[],
) {
  if (
    batch.map((r) => r.method).join() !== 'GET,POST,POST,GET,GET,POST' ||
    batch[3]?.path !== '{grantUrl}' ||
    clicks.length ||
    link?.download !== file.fileName ||
    !link.href.startsWith('blob:')
  )
    throw new Error('历史授权、取件或落盘次数不符')
}

async function readHistoryBytes(state: ProbeState, link: HTMLAnchorElement) {
  const original = state.original
  const data = new Uint8Array(await (await original(link.href)).arrayBuffer())
  if (data.join() !== state.jpeg.join()) throw new Error('历史取件字节不符')
  return data
}

async function checkHistoryDownloads(state: ProbeState, context: DownloadContext) {
  for (const [group, api] of Object.entries(state.modules.get('ic')!)) {
    if (!api.downloadHistory) continue
    state.client = 'ic.' + group + '.downloadHistory'
    const before = state.trace.length
    const file: HistoryFile = {
      assetId: 'a/1',
      versionId: 'v+3',
      contentType: 'image/jpeg',
      byteSize: state.jpeg.length,
      fileName: 'history.jpg',
    }
    await api.downloadHistory(
      { accountId: 'actor', workspaceId: state.work, projectId: 'p', kind: 'image' },
      { id: 'row', outputs: [file] },
      file,
      context.ctrl.signal,
    )
    const batch = state.trace.slice(before)
    const link = context.clicks.shift()
    checkHistoryBatch(batch, link, file, context.clicks)
    const data = await readHistoryBytes(state, link!)
    batch[3]!.bytes = data.length
  }
}

async function checkDeliveryDownloads(state: ProbeState, context: DownloadContext) {
  state.client = state.delivery + '.downloadItem'
  for (const id of ['first', 'second']) {
    const before = state.trace.length
    await context.downloads.downloadItem!(state.archive.id, state.item)
    const link = context.clicks.shift()
    if (
      state.trace.length !== before + 1 ||
      context.clicks.length ||
      link?.href !== location.origin + '/synthetic/' + id ||
      link.download !== state.item.fileName
    )
      throw new Error('交付授权或下载链接不符 ' + id)
    state.trace.push({
      client: state.client,
      method: 'GET',
      path: '{grantUrl}',
      value: link.download,
      via: 'anchor',
    })
    state.virtualNow += 1001
  }
  context.downloads.clearGrants!()
}

async function checkManifestDownload(state: ProbeState, context: DownloadContext) {
  state.client = state.delivery + '.downloadManifest'
  const before = state.trace.length
  await context.downloads.downloadManifest!(state.archive)
  const link = context.clicks.shift()
  if (
    state.trace.length !== before + 1 ||
    context.clicks.length ||
    link?.download !== state.archive.archiveDate + '-manifest.json' ||
    !link.href.startsWith('blob:')
  )
    throw new Error('交付清单下载不符')
  const original = state.original
  const blob = await (await original(link.href)).blob()
  if ((await blob.text()) !== JSON.stringify(state.manifest, null, 2) + '\n')
    throw new Error('交付清单内容不符')
  state.trace[before]!.bytes = blob.size
}

export async function checkDownloads(state: ProbeState) {
  const context = createDownloadContext(state)
  try {
    await checkHistoryDownloads(state, context)
    await checkDeliveryDownloads(state, context)
    await checkManifestDownload(state, context)
  } finally {
    context.cleanup()
  }
}

export const probeChecks = [
  moduleCall,
  factoryCall,
  resolveProbeCall,
  shouldRethrow,
  callProbe,
  expectedAccountChecks,
  validateRemakeResult,
  validateCanvasDownload,
  validateProjectIntent,
  validateDownloads,
  validateUploadPart,
  validateSpecialResult,
  validateProbeResult,
  probeEndpoint,
  createDownloadContext,
  checkHistoryBatch,
  readHistoryBytes,
  checkHistoryDownloads,
  checkDeliveryDownloads,
  checkManifestDownload,
  checkDownloads,
] as const
