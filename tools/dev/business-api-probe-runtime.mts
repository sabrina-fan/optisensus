export type RequestEvidence = {
  client: string
  method: string
  path: string
  value?: string
  bytes?: number
  rejectedBeforeFetch?: string[]
  via?: 'anchor' | 'url'
}

export type ProbeCall = (...args: unknown[]) => unknown
export type ProbeModule = Record<string, Record<string, ProbeCall>>
export type ProbeSession = { release: () => void; check: () => Promise<void> }
export type ProbeState = {
  trace: RequestEvidence[]
  original: typeof window.fetch
  client: string
  work: string
  bundle: string
  grant: string
  expiresAt: string
  target: string
  direct: {
    url: string
    method: string
    expiresAt: string
    headers: Record<string, string>
  }
  modules: Map<string, ProbeModule>
  factories: Map<string, Record<string, ProbeCall>>
  delivery: string
  reference: string
  accountCheck: string
  load: string
  actor: string
  session: ProbeSession | undefined
  canvasDownload: string
  verifyOriginal: string
  remakeDetail: string
  playback: {
    url: string
    purpose: string
    method: string
    expiresAt: string
    versionId: string
  }
  historyUrl: string
  canvasUrl: string
  jpeg: number[]
  uploadUrl: string
  archive: { id: string; archiveDate: string; manifestSha256: string }
  item: { id: string; versionId: string; fileName: string }
  manifest: { archiveId: string; versionId: string }
  losses: string[]
  clock: typeof Date.now
  virtualNow: number
}

type ProbeInput = {
  request: Request
  url: URL
  path: string
  record: RequestEvidence
}
type ProbeHandler = (
  state: ProbeState,
  input: ProbeInput,
) => Response | undefined | Promise<Response | undefined>

function directGrantPath(state: ProbeState, request: Request, url: URL) {
  return (
    request.url === state.target || url.pathname === '/synthetic-media' || request.url === state.historyUrl
  )
}

function requestPath(state: ProbeState, request: Request, url: URL) {
  if (directGrantPath(state, request, url)) return '{grantUrl}'
  if (request.url.startsWith(state.grant)) return request.url.replace(state.grant, '{grantUrl}')
  return request.url.replace('https://proxy.test/part', '{grantUrl}').replace(location.origin, '')
}

function narrationAccountResponse(state: ProbeState, request: Request, path: string) {
  state.trace.push({ client: state.accountCheck, method: request.method, path })
  if (request.method !== 'GET' || request.credentials !== 'same-origin' || request.cache !== 'no-store')
    throw new Error('口播账号核验请求不符')
  return Response.json({ status: 'ok', user: { id: state.actor } })
}

function readGrantIssuer(path: string) {
  if (path.includes('/segments/')) return 'jm.review.issueSegmentTransferGrant'
  if (path.includes('/rounds/')) return 'jm.rounds.fetchNarrationRoundReadGrant'
  return 'jm.finals.issueFinalCompositionReadGrant'
}

function narrationGrantResponse(state: ProbeState, request: Request, path: string) {
  const client = readGrantIssuer(path)
  state.trace.push({ client, method: request.method, path })
  return Response.json({
    status: 'ok',
    grant: {
      purpose: 'transfer',
      method: 'GET',
      expiresAt: state.expiresAt,
      versionId: 'v',
      url: '/synthetic-media',
    },
  })
}

function narrationResponse(state: ProbeState, request: Request, path: string) {
  if (state.client.startsWith('jm.') && path === '/api/workbench')
    return narrationAccountResponse(state, request, path)
  if (state.client.startsWith('jm.downloads.') && path.endsWith('/read-grants'))
    return narrationGrantResponse(state, request, path)
  return undefined
}

function respondLoad(state: ProbeState, { path }: ProbeInput) {
  if (state.client !== state.load) return undefined
  if (path.endsWith('/tasks')) return Response.json({ status: 'ok', tasks: [] })
  if (path.endsWith('/library')) return Response.json({ status: 'ok', libraries: [], defaultLibraryId: null })
  if (!path.endsWith('/models')) return undefined
  return Response.json({
    status: 'ok',
    purpose: 'video.generate',
    models: [],
    budget: {
      accounts: [],
      totals: {
        limitAmount: 0,
        reservedAmount: 0,
        settledAmount: 0,
        reversedAmount: 0,
        availableAmount: 0,
      },
    },
  })
}

function respondVerifyOriginal(state: ProbeState, { request, path, record }: ProbeInput) {
  if (state.client !== state.verifyOriginal) return undefined
  if (
    request.url !== state.canvasUrl ||
    request.method !== 'GET' ||
    request.headers.get('Range') !== 'bytes=0-11' ||
    request.redirect !== 'error' ||
    request.cache !== 'no-store'
  )
    throw new Error('原件范围请求不符')
  record.path = path
  record.bytes = 12
  return new Response(new Uint8Array(12), { status: 206, headers: { 'Content-Type': 'image/png' } })
}

function respondRemakeDetail(state: ProbeState) {
  if (state.client !== state.remakeDetail) return undefined
  return Response.json({
    status: 'ok',
    plan: {},
    version: {},
    versions: [],
    runs: [{ playback: state.playback }],
  })
}

async function historyVisibilityResponse(input: ProbeInput) {
  const body = (await input.request.json()) as { kind: string; ids: string[] }
  if (body.kind !== 'image' || body.ids.join() !== 'row') throw new Error('历史可见性参数不符')
  return Response.json({ status: 'ok', excludedIds: [] })
}

async function historyGrantResponse(state: ProbeState, input: ProbeInput) {
  const body = (await input.request.json()) as { purpose: string }
  if (body.purpose !== 'transfer') throw new Error('历史授权用途不符')
  return Response.json(
    {
      status: 'ok',
      grant: {
        url: state.historyUrl,
        purpose: 'transfer',
        method: 'GET',
        versionId: 'v+3',
        expiresAt: state.expiresAt,
      },
    },
    { status: 201 },
  )
}

function historyImageResponse(state: ProbeState, input: ProbeInput) {
  const { request } = input
  if (
    request.url !== state.historyUrl ||
    request.credentials !== 'omit' ||
    request.redirect !== 'error' ||
    request.cache !== 'no-store'
  )
    throw new Error('历史取件地址或凭据不符')
  return new Response(new Uint8Array(state.jpeg), {
    headers: { 'Content-Type': 'image/jpeg' },
  })
}

async function respondDownloadHistory(state: ProbeState, input: ProbeInput) {
  if (!state.client.endsWith('.downloadHistory')) return undefined
  const { path } = input
  if (path === '/api/workbench') return Response.json({ status: 'ok', user: { id: 'actor' } })
  if (path.endsWith('/generation-history/visibility')) return historyVisibilityResponse(input)
  if (path.endsWith('/assets/a%2F1/versions/v%2B3/read-grants')) return historyGrantResponse(state, input)
  return historyImageResponse(state, input)
}

function respondCanvasDownload(state: ProbeState, { request }: ProbeInput) {
  if (state.client !== state.canvasDownload) return undefined
  if (
    !state.canvasUrl ||
    request.url !== state.canvasUrl ||
    request.method !== 'GET' ||
    request.redirect !== 'error' ||
    request.cache !== 'no-store'
  )
    throw new Error('画布取件请求不符')
  return new Response(new Uint8Array(state.jpeg), {
    headers: { 'Content-Type': 'image/jpeg' },
  })
}

async function respondReference(state: ProbeState, { request, path, record }: ProbeInput) {
  if (state.client !== state.reference) return undefined
  if (path.endsWith('/references/product/uploads')) {
    return Response.json({
      status: 'ok',
      upload: {
        role: 'product',
        uploadId: 'up',
        status: 'pending',
        fileName: 'synthetic.mp4',
        contentType: 'video/mp4',
        byteSize: 3,
        partSizeBytes: 3,
        partCount: 1,
        uploadedParts: [],
        expiresAt: state.expiresAt,
        graceUntil: state.expiresAt,
        uploadGrant: { url: state.uploadUrl, method: 'PUT', expiresAt: state.expiresAt },
      },
    })
  }
  if (!path.endsWith('/complete')) return undefined
  const payload = (await request.json()) as { expectedVersion: number }
  record.value = String(payload.expectedVersion)
  return undefined
}

function respondDeliveryManifest(state: ProbeState) {
  if (state.client !== state.delivery + '.downloadManifest') return undefined
  return Response.json({
    status: 'ok',
    manifest: state.manifest,
    manifestSha256: state.archive.manifestSha256,
  })
}

function respondDeliveryItem(state: ProbeState, { path }: ProbeInput) {
  if (state.client !== state.delivery + '.downloadItem') return undefined
  const renew = path.endsWith('/first/renew')
  const grantId = renew ? 'second' : 'first'
  return Response.json({
    status: 'ok',
    grant: {
      grantId,
      archiveId: state.archive.id,
      itemId: state.item.id,
      versionId: state.item.versionId,
      purpose: 'transfer',
      method: 'GET',
      url: '/synthetic/' + grantId,
      expiresAt: new Date(state.virtualNow + 1000).toISOString(),
      renewedFromGrantId: renew ? 'first' : null,
    },
  })
}

async function respondProjectIntent(state: ProbeState, input: ProbeInput) {
  if (state.client !== 'shared.projectIntent.createProjectIntent.submit') return undefined
  if (input.path === '/api/workbench') return Response.json({ status: 'ok', user: { id: 'synthetic' } })
  const payload = (await input.request.json()) as { name: string }
  input.record.value = payload.name
  return Response.json({ status: 'ok', project: { id: 'prj_synthetic' } }, { status: 201 })
}

async function respondWorkspaceCreate(state: ProbeState, input: ProbeInput) {
  if (state.client !== 'shared.workspace.createProject') return undefined
  const body = (await input.request.json()) as { name: string }
  input.record.value = body.name
  return undefined
}

async function respondUploadPart(state: ProbeState, input: ProbeInput) {
  const upload = state.client === 'shared.upload.sendUploadPart' || state.client === state.reference
  if (!upload || input.request.method !== 'PUT') return undefined
  const data = await input.request.text()
  input.record.bytes = data.length
  if (data !== 'abc') throw new Error('上传字节不符')
  return undefined
}

async function respondUploadAction(state: ProbeState, input: ProbeInput) {
  const action = input.url.searchParams.get('action')
  if (action === 'prepare') return Response.json({ direct: state.direct })
  if (action === 'confirm')
    return Response.json({ partNumber: 1, ...((await input.request.json()) as object) })
  return undefined
}

function respondGrantDownload(_state: ProbeState, { path }: ProbeInput) {
  return path.startsWith('{grantUrl}') ? new Response('synthetic-download', { status: 200 }) : undefined
}

function responseHandlers(): ProbeHandler[] {
  return [
    respondLoad,
    respondVerifyOriginal,
    respondRemakeDetail,
    respondDownloadHistory,
    respondCanvasDownload,
    respondReference,
    respondDeliveryManifest,
    respondDeliveryItem,
    respondProjectIntent,
    respondWorkspaceCreate,
    respondUploadPart,
    respondUploadAction,
    respondGrantDownload,
  ]
}

async function respondToRequest(state: ProbeState, input: ProbeInput) {
  for (const respond of responseHandlers()) {
    const response = await respond(state, input)
    if (response) return response
  }
  return Response.json({}, { status: 400 })
}

export function installFetch(state: ProbeState) {
  state.original = window.fetch
  window.fetch = async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    const path = requestPath(state, request, url)
    const special = narrationResponse(state, request, path)
    if (special) return special
    const record: RequestEvidence = { client: state.client, method: request.method, path }
    state.trace.push(record)
    return respondToRequest(state, { request, url, path, record })
  }
}

export const probeRuntime = [
  directGrantPath,
  requestPath,
  narrationAccountResponse,
  readGrantIssuer,
  narrationGrantResponse,
  narrationResponse,
  respondLoad,
  respondVerifyOriginal,
  respondRemakeDetail,
  historyVisibilityResponse,
  historyGrantResponse,
  historyImageResponse,
  respondDownloadHistory,
  respondCanvasDownload,
  respondReference,
  respondDeliveryManifest,
  respondDeliveryItem,
  respondProjectIntent,
  respondWorkspaceCreate,
  respondUploadPart,
  respondUploadAction,
  respondGrantDownload,
  responseHandlers,
  respondToRequest,
  installFetch,
] as const
