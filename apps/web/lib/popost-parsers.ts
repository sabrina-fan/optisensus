import {
  allDefined,
  bool,
  intAtLeast,
  isRec,
  nullableNum,
  nullableStr,
  num,
  parseArray,
  str,
  type Rec,
} from './popost-parse-base.ts'
import type {
  PopostDetail,
  PopostDownloadGrant,
  PopostEngine,
  PopostEngineId,
  PopostPlayback,
  PopostProject,
  PopostRender,
  PopostRenderKind,
  PopostRenderManifest,
  PopostRenderStatus,
  PopostScene,
  PopostSpec,
  PopostVersion,
  PopostVersionSummary,
  PopostVoice,
} from './popost-types.ts'

function engineIdOf(value: unknown): PopostEngineId | undefined {
  return value === 'self' || value === 'internal-popost' ? value : undefined
}

function formatOf(value: unknown): PopostSpec['format'] | undefined {
  return value === 'video' || value === 'graphic' ? value : undefined
}

function styleOf(value: unknown): PopostSpec['style'] | undefined {
  return value === 'dissolve' || value === 'signal' ? value : undefined
}

function kindOf(value: unknown): PopostRenderKind | undefined {
  return value === 'preview' || value === 'render' ? value : undefined
}

function statusOf(value: unknown): PopostRenderStatus | undefined {
  return value === 'pending' || value === 'succeeded' || value === 'failed' ? value : undefined
}

function engineLicenseOf(value: unknown): PopostEngine['license'] | undefined {
  if (!isRec(value)) return undefined
  const approvedVersion = value.approvedVersion
  const parsed = {
    approved: bool(value.approved),
    state: value.state === 'approved' || value.state === 'blocked' ? value.state : undefined,
    internalOnly: bool(value.internalOnly),
    basis: str(value.basis),
    evidenceRef: str(value.evidenceRef),
    licenseNotice: str(value.licenseNotice),
    ...(typeof approvedVersion === 'string' ? { approvedVersion } : {}),
  }
  return allDefined(parsed) ? (parsed as PopostEngine['license']) : undefined
}

function engineRuntimeOf(value: unknown): PopostEngine['runtime'] | undefined {
  if (!isRec(value)) return undefined
  const available = bool(value.available)
  return available === undefined ? undefined : { available }
}

function parseEngine(value: unknown): PopostEngine | undefined {
  if (!isRec(value)) return undefined
  const engine = engineIdOf(value.engine)
  const label = str(value.label)
  const license = engineLicenseOf(value.license)
  const runtime = engineRuntimeOf(value.runtime)
  if (!engine || label === undefined || !license || !runtime) return undefined
  return { engine, label, license, runtime }
}

function parseProject(value: unknown): PopostProject | undefined {
  if (!isRec(value)) return undefined
  const parsed = {
    popostId: str(value.popostId),
    name: str(value.name),
    latestVersion: intAtLeast(value.latestVersion, 1),
    createdAt: str(value.createdAt),
    updatedAt: str(value.updatedAt),
  }
  return allDefined(parsed) ? (parsed as PopostProject) : undefined
}

function parseScene(value: unknown): PopostScene | undefined {
  if (!isRec(value)) return undefined
  const parsed = {
    heading: str(value.heading),
    body: str(value.body),
    narration: nullableStr(value.narration),
    seconds: num(value.seconds),
    visualVersionId: nullableStr(value.visualVersionId),
    audioVersionId: nullableStr(value.audioVersionId),
  }
  return allDefined(parsed) ? (parsed as PopostScene) : undefined
}

function parseVoice(value: unknown): PopostVoice | undefined {
  if (!isRec(value)) return undefined
  const parsed = {
    enabled: bool(value.enabled),
    voice: nullableStr(value.voice),
    profileKey: nullableStr(value.profileKey),
    parameters: isRec(value.parameters) ? value.parameters : undefined,
  }
  return allDefined(parsed) ? (parsed as PopostVoice) : undefined
}

function isDubScene(scene: unknown) {
  return (
    scene === 'Audio' || scene === 'Music' || scene === 'Narrate' || scene === 'Drama' || scene === 'Game'
  )
}

function isDubVolume(volume: unknown): volume is number {
  return typeof volume === 'number' && Number.isInteger(volume) && volume >= 0 && volume <= 100
}

function isSourceVersion(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function parseDub(value: unknown): PopostSpec['dub'] {
  if (!isRec(value)) return
  const { scene, mode, align, volume, sourceVersionId } = value
  const vadProfile = nullableStr(value.vadProfile)
  const separationProfile = nullableStr(value.separationProfile)
  if (
    !isDubScene(scene) ||
    (mode !== 'compatible' && mode !== 'separate') ||
    typeof align !== 'boolean' ||
    !isDubVolume(volume) ||
    !isSourceVersion(sourceVersionId) ||
    vadProfile === undefined ||
    separationProfile === undefined
  )
    return
  return { scene, mode, align, volume, sourceVersionId, vadProfile, separationProfile }
}

export function parseSpec(value: unknown): PopostSpec | undefined {
  if (!isRec(value)) return undefined
  const scenes = parseArray(value.scenes, parseScene)
  const parsed = {
    format: formatOf(value.format),
    width: num(value.width),
    height: num(value.height),
    fps: value.fps === 30 ? (30 as const) : undefined,
    style: styleOf(value.style),
    fontFamily: str(value.fontFamily),
    script: nullableStr(value.script),
    voice: parseVoice(value.voice),
    ...(value.dub === undefined ? {} : { dub: parseDub(value.dub) }),
    scenes,
  }
  return allDefined(parsed) ? (parsed as PopostSpec) : undefined
}

function parseVersionSummary(value: unknown): PopostVersionSummary | undefined {
  if (!isRec(value)) return undefined
  const parsed = {
    version: intAtLeast(value.version, 1),
    name: str(value.name),
    snapshotDigest: str(value.snapshotDigest),
    createdAt: str(value.createdAt),
  }
  return allDefined(parsed) ? (parsed as PopostVersionSummary) : undefined
}

function parseVersion(value: unknown): PopostVersion | undefined {
  const summary = parseVersionSummary(value)
  const spec = isRec(value) ? parseSpec(value.spec) : undefined
  if (!summary || !spec) return undefined
  return { ...summary, spec }
}

function parsePlayback(value: unknown): PopostPlayback | undefined {
  if (!isRec(value)) return undefined
  const parsed = {
    url: str(value.url),
    method: str(value.method),
    expiresAt: str(value.expiresAt),
    purpose: str(value.purpose),
    versionId: str(value.versionId),
  }
  return allDefined(parsed) ? (parsed as PopostPlayback) : undefined
}

function parseRender(value: unknown): PopostRender | undefined {
  if (!isRec(value)) return undefined
  const manifest: PopostRenderManifest = isRec(value.manifest) ? (value.manifest as PopostRenderManifest) : {}
  const playback = parsePlayback(value.playback)
  const parsed = {
    renderId: str(value.renderId),
    popostId: str(value.popostId),
    version: intAtLeast(value.version, 1),
    requestKey: str(value.requestKey),
    kind: kindOf(value.kind),
    engine: engineIdOf(value.engine),
    status: statusOf(value.status),
    attempt: intAtLeast(value.attempt, 1),
    snapshotDigest: str(value.snapshotDigest),
    planDigest: str(value.planDigest),
    outputVersionId: nullableStr(value.outputVersionId),
    outputSha256: nullableStr(value.outputSha256),
    outputBytes: nullableNum(value.outputBytes),
    fileName: nullableStr(value.fileName),
    contentType: nullableStr(value.contentType),
    manifest,
    errorCode: nullableStr(value.errorCode),
    errorMessage: nullableStr(value.errorMessage),
    createdAt: str(value.createdAt),
    updatedAt: str(value.updatedAt),
  }
  if (!allDefined(parsed)) return undefined
  return { ...(parsed as PopostRender), ...(playback ? { playback } : {}) }
}

function parseDetail(value: unknown): PopostDetail | undefined {
  if (!isRec(value)) return undefined
  const project = parseProject(value.project)
  const version = parseVersion(value.version)
  const versions = parseArray(value.versions, parseVersionSummary)
  const renders = parseArray(value.renders, parseRender)
  if (!project || !version || !versions || !renders) return undefined
  return { project, version, versions, renders }
}

export function parseEnginesEnvelope(value: unknown): PopostEngine[] | undefined {
  if (!isRec(value)) return undefined
  return parseArray(value.engines, parseEngine)
}

export function parseProjectsEnvelope(value: unknown): PopostProject[] | undefined {
  if (!isRec(value)) return undefined
  return parseArray(value.projects, parseProject)
}

export function parseDetailEnvelope(value: unknown): PopostDetail | undefined {
  return parseDetail(value)
}

export function parseCreateEnvelope(value: unknown): (PopostDetail & { reused: boolean }) | undefined {
  const detail = parseDetail(value)
  const reused = isRec(value) ? bool(value.reused) : undefined
  if (!detail || reused === undefined) return undefined
  return { ...detail, reused }
}

export function parseRenderEnvelope(value: unknown): { reused: boolean; render: PopostRender } | undefined {
  if (!isRec(value)) return undefined
  const render = parseRender(value.render)
  const reused = bool(value.reused)
  if (!render || reused === undefined) return undefined
  return { reused, render }
}

export function parseRetryEnvelope(value: unknown): PopostRender | undefined {
  return isRec(value) ? parseRender(value.render) : undefined
}

export function parseGrantEnvelope(value: unknown): PopostDownloadGrant | undefined {
  if (!isRec(value) || !isRec(value.grant)) return undefined
  const grant = value.grant as Rec
  const parsed = {
    url: str(grant.url),
    method: str(grant.method),
    expiresAt: str(grant.expiresAt),
    purpose: str(grant.purpose),
    versionId: str(grant.versionId),
    fileName: str(grant.fileName),
    sha256: str(grant.sha256),
    bytes: num(grant.bytes),
    contentType: str(grant.contentType),
  }
  return allDefined(parsed) ? (parsed as PopostDownloadGrant) : undefined
}
