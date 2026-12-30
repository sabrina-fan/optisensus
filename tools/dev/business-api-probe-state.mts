import type { ProbeModule, ProbeState } from './business-api-probe-runtime.mts'

function createProbeFixtures() {
  const now = Math.floor(Date.now() / 1000)
  const expiresAt = new Date((now + 55) * 1000).toISOString()
  const time = now + ';' + (now + 55)
  const query = new URLSearchParams({
    'q-sign-time': time,
    'q-key-time': time,
    'q-ak': 'test',
    'q-sign-algorithm': 'sha1',
    'q-signature': 'a'.repeat(40),
    'x-cos-security-token': 'test',
    'q-header-list': 'content-length;content-type;host;x-cos-forbid-overwrite',
  })
  const target = 'https://test-123.cos.ap-beijing.myqcloud.com/part?' + query.toString()
  const direct = {
    url: target,
    method: 'PUT',
    expiresAt,
    headers: { 'content-type': 'video/mp4', 'x-cos-forbid-overwrite': 'true' },
  }
  return { expiresAt, target, direct }
}

async function loadProbeModules() {
  const modules = new Map<string, ProbeModule>()
  for (const name of ['ic', 'cy', 'jm', 'shared'])
    modules.set(name, (await import('/' + name + '.js')) as ProbeModule)
  return modules
}

export async function createProbeState(): Promise<ProbeState> {
  const { expiresAt, target, direct } = createProbeFixtures()
  const clock = Date.now
  return {
    trace: [],
    original: window.fetch,
    client: '',
    work: 'w',
    bundle: 'bnd_' + 'a'.repeat(36),
    grant: 'https://platform.test/v1/cos/grants/g?sig=test&transport=cos-direct-v1',
    expiresAt,
    target,
    direct,
    modules: await loadProbeModules(),
    factories: new Map(),
    delivery: 'shared.delivery.createDeliveryDownloads',
    reference: 'jm.references.createReferenceUploadAction',
    accountCheck: 'jm.narration.openNarrationSession.check',
    load: 'jm.narration.createNarrationApi.load',
    actor: 'synthetic',
    session: undefined,
    canvasDownload: 'ic.canvasMedia.downloadEntry',
    verifyOriginal: 'ic.canvasPng.verifyOriginal',
    remakeDetail: 'ic.remakePlan.getRemakePlan',
    playback: {
      url: '/synthetic-preview?sig=run',
      purpose: 'preview',
      method: 'GET',
      expiresAt,
      versionId: 'v',
    },
    historyUrl: 'https://media.invalid/history?sig=synthetic',
    canvasUrl: '',
    jpeg: [255, 216, 0, 255, 217],
    uploadUrl: '',
    archive: { id: 'archive', archiveDate: '2026-12-30', manifestSha256: 'synthetic-digest' },
    item: { id: 'item', versionId: 'version', fileName: 'synthetic.mp4' },
    manifest: { archiveId: 'archive', versionId: 'version' },
    losses: [],
    clock,
    virtualNow: clock(),
  }
}

export const probeStateRuntime = [createProbeFixtures, loadProbeModules, createProbeState] as const
