import type {
  DraftAssetOption,
  DraftAuthorizationView,
  DraftGrantView,
  DraftReconcileResult,
  DraftReferenceView,
  DraftRenderRequestView,
  DraftSummaryView,
  DraftVersionHistory,
  DraftView,
} from './draft-model.ts'

type JsonRecord = Record<string, unknown>

function recordOf(value: unknown): JsonRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined
}

function textOf(record: JsonRecord, key: string): string | undefined {
  const value = record[key]
  return typeof value === 'string' ? value : undefined
}

function numberField(record: JsonRecord, key: string): number | undefined {
  const value = record[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function booleanField(record: JsonRecord, key: string): boolean | undefined {
  const value = record[key]
  return typeof value === 'boolean' ? value : undefined
}

function nullableText(record: JsonRecord, key: string): string | null | undefined {
  const value = record[key]
  if (value === null) return null
  return typeof value === 'string' ? value : undefined
}

function nullableNumber(record: JsonRecord, key: string): number | null | undefined {
  const value = record[key]
  if (value === null) return null
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function parseAuthorization(value: unknown): DraftAuthorizationView | undefined {
  const record = recordOf(value)
  if (!record) return undefined
  const state = textOf(record, 'state')
  const expiresAt = textOf(record, 'expiresAt')
  const playbackPaused = booleanField(record, 'playbackPaused')
  const downloadPaused = booleanField(record, 'downloadPaused')
  if (state !== 'active' && state !== 'expired') return undefined
  if (expiresAt === undefined) return undefined
  if (playbackPaused === undefined || downloadPaused === undefined) return undefined
  return { state, expiresAt, playbackPaused, downloadPaused }
}

function parseReference(value: unknown): DraftReferenceView | undefined {
  const record = recordOf(value)
  if (!record) return undefined
  const referenceId = textOf(record, 'referenceId')
  const assetId = textOf(record, 'assetId')
  const versionId = textOf(record, 'versionId')
  const state = textOf(record, 'state')
  const publishable = booleanField(record, 'publishable')
  const position = numberField(record, 'position')
  const message = textOf(record, 'message')
  if ([referenceId, assetId, versionId, state, message].some((item) => item === undefined)) {
    return undefined
  }
  if (publishable === undefined || position === undefined) return undefined
  return {
    referenceId: referenceId!,
    assetId: assetId!,
    versionId: versionId!,
    state: state!,
    publishable,
    position,
    message: message!,
  }
}

function parseVersion(value: unknown): DraftVersionHistory | undefined {
  const record = recordOf(value)
  if (!record) return undefined
  const version = numberField(record, 'version')
  const title = textOf(record, 'title')
  const text = textOf(record, 'text')
  const referenceCount = numberField(record, 'referenceCount')
  const current = booleanField(record, 'current')
  const createdAt = textOf(record, 'createdAt')
  if ([title, text, createdAt].some((item) => item === undefined)) return undefined
  if ([version, referenceCount, current].some((item) => item === undefined)) return undefined
  return {
    version: version!,
    title: title!,
    text: text!,
    referenceCount: referenceCount!,
    current: current!,
    createdAt: createdAt!,
  }
}

function parseRenderRequest(value: unknown): DraftRenderRequestView | undefined {
  const record = recordOf(value)
  if (!record) return undefined
  const requestId = textOf(record, 'requestId')
  const version = numberField(record, 'version')
  const requestKey = textOf(record, 'requestKey')
  const status = textOf(record, 'status')
  const createdAt = textOf(record, 'createdAt')
  if ([requestId, version, requestKey, status, createdAt].some((item) => item === undefined)) {
    return undefined
  }
  return {
    requestId: requestId!,
    version: version!,
    requestKey: requestKey!,
    status: status!,
    createdAt: createdAt!,
  }
}

function parseSummary(value: unknown): DraftSummaryView | undefined {
  const record = recordOf(value)
  if (!record) return undefined
  const draftId = textOf(record, 'draftId')
  const projectId = textOf(record, 'projectId')
  const title = textOf(record, 'title')
  const status = textOf(record, 'status')
  const currentVersion = numberField(record, 'currentVersion')
  const publishedVersion = nullableNumber(record, 'publishedVersion')
  const publishedAt = nullableText(record, 'publishedAt')
  const authorization = parseAuthorization(record.authorization)
  const referencesConfirmed = booleanField(record, 'referencesConfirmed')
  const publishable = booleanField(record, 'publishable')
  const renderable = booleanField(record, 'renderable')
  const referenceCount = numberField(record, 'referenceCount')
  const pendingReferenceCount = numberField(record, 'pendingReferenceCount')
  const needsReselectCount = numberField(record, 'needsReselectCount')
  const updatedAt = textOf(record, 'updatedAt')
  const values = [
    draftId,
    projectId,
    title,
    status,
    currentVersion,
    publishedVersion,
    publishedAt,
    authorization,
    referencesConfirmed,
    publishable,
    renderable,
    referenceCount,
    pendingReferenceCount,
    needsReselectCount,
    updatedAt,
  ]
  if (!values.every((item) => item !== undefined)) return undefined
  if (status !== 'draft' && status !== 'published') return undefined
  return {
    draftId: draftId!,
    projectId: projectId!,
    title: title!,
    status,
    currentVersion: currentVersion!,
    publishedVersion: publishedVersion as number | null,
    publishedAt: publishedAt as string | null,
    authorization: authorization!,
    referencesConfirmed: referencesConfirmed!,
    publishable: publishable!,
    renderable: renderable!,
    referenceCount: referenceCount!,
    pendingReferenceCount: pendingReferenceCount!,
    needsReselectCount: needsReselectCount!,
    updatedAt: updatedAt!,
  }
}

function parseDetailRecord(record: JsonRecord): DraftView | undefined {
  const summary = parseSummary(record)
  if (!summary) return undefined
  const createdAt = textOf(record, 'createdAt')
  if (!createdAt || !Array.isArray(record.references)) return undefined
  if (!Array.isArray(record.versions) || !Array.isArray(record.renderRequests)) return undefined
  const references = record.references.map(parseReference)
  const versions = record.versions.map(parseVersion)
  const renderRequests = record.renderRequests.map(parseRenderRequest)
  if (references.some((item) => !item) || versions.some((item) => !item)) return undefined
  if (renderRequests.some((item) => !item)) return undefined
  return {
    ...summary,
    references: references as DraftReferenceView[],
    versions: versions as DraftVersionHistory[],
    renderRequests: renderRequests as DraftRenderRequestView[],
    createdAt,
  }
}

export function parseDraftRenderRequest(payload: unknown): DraftRenderRequestView | undefined {
  const record = recordOf(payload)
  if (!record || record.status !== 'ok') return undefined
  return parseRenderRequest(record.renderRequest)
}

export function parseDraftDetail(payload: unknown): DraftView | undefined {
  const record = recordOf(payload)
  if (!record || record.status !== 'ok') return undefined
  const draft = recordOf(record.draft)
  return draft ? parseDetailRecord(draft) : undefined
}

export function parseDraftList(payload: unknown): DraftSummaryView[] | undefined {
  const record = recordOf(payload)
  if (!record || record.status !== 'ok' || !Array.isArray(record.drafts)) return undefined
  const drafts = record.drafts.map(parseSummary)
  return drafts.some((item) => !item) ? undefined : (drafts as DraftSummaryView[])
}

export function parseDraftReconcile(payload: unknown): DraftReconcileResult | undefined {
  const record = recordOf(payload)
  if (!record) return undefined
  const outbox = recordOf(record.outbox)
  if (!outbox) return undefined
  const drained = numberField(outbox, 'drained')
  const pending = numberField(outbox, 'pending')
  const draft = parseDraftDetail(payload)
  if (drained === undefined || pending === undefined || !draft) return undefined
  return { outbox: { drained, pending }, draft }
}

export function parseDraftGrant(payload: unknown): DraftGrantView | undefined {
  const record = recordOf(payload)
  if (!record || record.status !== 'ok') return undefined
  const grant = recordOf(record.grant)
  if (!grant) return undefined
  const referenceId = textOf(grant, 'referenceId')
  const url = textOf(grant, 'url')
  const method = textOf(grant, 'method')
  const expiresAt = textOf(grant, 'expiresAt')
  const purpose = textOf(grant, 'purpose')
  const versionId = textOf(grant, 'versionId')
  if ([referenceId, url, method, expiresAt, purpose, versionId].some((item) => item === undefined)) {
    return undefined
  }
  return {
    kind: 'playback',
    referenceId: referenceId!,
    url: url!,
    method: method!,
    expiresAt: expiresAt!,
    purpose: purpose!,
    versionId: versionId!,
  }
}

export function parseDraftAssets(payload: unknown): DraftAssetOption[] | undefined {
  const record = recordOf(payload)
  if (!record || record.status !== 'ok' || !Array.isArray(record.assets)) return undefined
  const options: DraftAssetOption[] = []
  for (const value of record.assets) {
    const asset = recordOf(value)
    if (!asset) return undefined
    const assetId = textOf(asset, 'id')
    const name = textOf(asset, 'name')
    const status = textOf(asset, 'status')
    if (!assetId || !name || !status) return undefined
    options.push({ assetId, name, status })
  }
  return options
}
