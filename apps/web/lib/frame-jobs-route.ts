const PREFIX = '/api/cy/frame-jobs/'

type ProxyKind = 'json' | 'stream' | 'binary' | 'part'

export type ProxyTarget = {
  readonly kind: ProxyKind
  readonly path: string
  readonly allowPost: boolean
  readonly stripUploadGrant?: boolean
  readonly uploadId?: string
  readonly partNumber?: number
}

type Prefix = {
  readonly workspaceId: string
  readonly projectId: string
  readonly rest: string[]
}

type StudioRoute = {
  readonly kind: ProxyKind
  readonly suffix: string
  readonly allowPost: boolean
  readonly stripUploadGrant?: boolean
  readonly uploadId?: string
  readonly partNumber?: number
  readonly atProject?: boolean
}

function decodeSegment(raw: string): string | undefined {
  try {
    const value = decodeURIComponent(raw)
    if (value.length === 0 || value === '.' || value === '..' || value.length > 1024) return undefined
    return /[/\\\0]/u.test(value) ? undefined : value
  } catch {
    return undefined
  }
}

function safeSegments(url: URL): string[] | undefined {
  if (!url.pathname.startsWith(PREFIX)) return undefined
  const raw = url.pathname
    .slice(PREFIX.length)
    .split('/')
    .filter((part) => part.length > 0)
  if (raw.length < 6) return undefined
  const decoded = raw.map(decodeSegment)
  return decoded.some((part) => part === undefined) ? undefined : (decoded as string[])
}

function validIdentifier(value: string): boolean {
  return /^[A-Za-z0-9._:-]{1,128}$/u.test(value)
}

function validJobId(value: string): boolean {
  return validIdentifier(value)
}

function validUploadId(value: string): boolean {
  return /^upl_[A-Za-z0-9._:-]{1,128}$/u.test(value)
}

function validPartNumber(value: string): number | undefined {
  if (!/^\d{1,4}$/u.test(value)) return undefined
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 64_000 ? parsed : undefined
}

function prefixOf(parts: readonly string[]): Prefix | undefined {
  if (parts.length < 6) return undefined
  const [workspaceId, workbenches, workbench, projects, projectId, frameJobs, ...rest] = parts
  if (
    workbenches !== 'workbenches' ||
    workbench !== 'cy' ||
    projects !== 'projects' ||
    frameJobs !== 'frame-jobs'
  ) {
    return undefined
  }
  if (!workspaceId || !projectId) return undefined
  return { workspaceId, projectId, rest }
}

function sourceRoute(rest: readonly string[]): StudioRoute | undefined {
  const [first, second, third] = rest
  if (first === 'source-readiness' && rest.length === 1) {
    return { kind: 'json', suffix: '/source-readiness', allowPost: true }
  }
  if (first !== 'sources' || second === undefined || third !== 'video' || rest.length !== 3) {
    return undefined
  }
  return {
    kind: 'binary',
    suffix: `/sources/${encodeURIComponent(second)}/video`,
    allowPost: false,
  }
}

function uploadPartRoute(uploadId: string, rawPart: string | undefined): StudioRoute | undefined {
  if (rawPart === undefined) return undefined
  const partNumber = validPartNumber(rawPart)
  if (partNumber === undefined) return undefined
  return {
    kind: 'part',
    suffix: `/assets/uploads/${encodeURIComponent(uploadId)}/parts/${partNumber}`,
    allowPost: true,
    uploadId,
    partNumber,
    atProject: true,
  }
}

function uploadRoute(rest: readonly string[]): StudioRoute | undefined {
  if (rest.length === 2) {
    return {
      kind: 'json',
      suffix: '/assets/uploads',
      allowPost: true,
      stripUploadGrant: true,
      atProject: true,
    }
  }
  if (rest.length < 3) return undefined
  const [, , third, fourth, fifth] = rest
  if (third === undefined || !validUploadId(third)) return undefined
  if (rest.length === 3) {
    return {
      kind: 'json',
      suffix: `/assets/uploads/${encodeURIComponent(third)}`,
      allowPost: false,
      atProject: true,
    }
  }
  if (rest.length === 4) {
    if (fourth !== 'complete' && fourth !== 'grant') return undefined
    return {
      kind: 'json',
      suffix: `/assets/uploads/${encodeURIComponent(third)}/${fourth}`,
      stripUploadGrant: fourth === 'grant',
      allowPost: true,
      atProject: true,
    }
  }
  if (rest.length !== 5 || fourth !== 'parts') return undefined
  return uploadPartRoute(third, fifth)
}

function assetsRoute(rest: readonly string[]): StudioRoute | undefined {
  if (rest.length === 1) {
    return { kind: 'json', suffix: '/assets', allowPost: false, atProject: true }
  }
  if (rest[1] !== 'uploads') return undefined
  return uploadRoute(rest)
}

function baseRouteOf(rest: readonly string[]): StudioRoute | undefined {
  const [first] = rest
  if (first === 'source-readiness') return sourceRoute(rest)
  if (first === 'sources') return sourceRoute(rest)
  if (first === 'assets') return assetsRoute(rest)
  return undefined
}

const JOB_TAILS: Readonly<Record<string, Omit<StudioRoute, 'suffix'>>> = {
  '': { kind: 'json', allowPost: false },
  reconcile: { kind: 'json', allowPost: true },
  events: { kind: 'json', allowPost: false },
  'events/stream': { kind: 'stream', allowPost: false },
  'preview-links': { kind: 'json', allowPost: true },
  'preview-links/refresh': { kind: 'json', allowPost: true },
  'preview-revoke': { kind: 'json', allowPost: true },
  authorization: { kind: 'json', allowPost: true },
  cancel: { kind: 'json', allowPost: true },
  retry: { kind: 'json', allowPost: true },
}

function previewRoute(base: string, jobId: string, tailParts: readonly string[]): ProxyTarget | undefined {
  if (tailParts.length !== 2 || tailParts[0] !== 'preview') return undefined
  const token = tailParts[1]
  if (token === undefined) return undefined
  return {
    kind: 'binary',
    path: `${base}/${encodeURIComponent(jobId)}/preview/${encodeURIComponent(token)}`,
    allowPost: false,
  }
}

function jobTailRoute(base: string, jobId: string, tailParts: readonly string[]): ProxyTarget | undefined {
  const tail = tailParts.join('/')
  if (tail === 'preview') return undefined
  const tailTarget = JOB_TAILS[tail]
  if (!tailTarget) return undefined
  const suffix =
    tail.length === 0
      ? ''
      : `/${tail
          .split('/')
          .map((part) => encodeURIComponent(part))
          .join('/')}`
  return { ...tailTarget, path: `${base}/${encodeURIComponent(jobId)}${suffix}` }
}

function jobRouteOf(base: string, rest: readonly string[]): ProxyTarget | undefined {
  const [jobId, ...tailParts] = rest
  if (!jobId || !validJobId(jobId)) return undefined
  const preview = previewRoute(base, jobId, tailParts)
  if (preview !== undefined) return preview
  return jobTailRoute(base, jobId, tailParts)
}

function targetOf(parts: readonly string[]): ProxyTarget | undefined {
  const prefix = prefixOf(parts)
  if (!prefix) return undefined
  const projectBase = `/v1/workbench/workspaces/${encodeURIComponent(prefix.workspaceId)}/workbenches/cy/projects/${encodeURIComponent(prefix.projectId)}`
  const base = `${projectBase}/frame-jobs`
  const { rest } = prefix
  if (rest.length === 0) return { kind: 'json', path: base, allowPost: true }
  const baseRoute = baseRouteOf(rest)
  if (baseRoute) {
    const { suffix, atProject, ...flags } = baseRoute
    return { ...flags, path: `${atProject === true ? projectBase : base}${suffix}` }
  }
  return jobRouteOf(base, rest)
}

export function targetForUrl(url: URL): ProxyTarget | undefined {
  const parts = safeSegments(url)
  return parts === undefined ? undefined : targetOf(parts)
}
