import { sha256 } from './fingerprint.ts'
import { kindsForWords, type CyCc0SearchWord, type parseSoundPage } from './protocol.ts'
import type { CyCc0CatalogEntry } from './types.ts'
import type { CyCc0FetchResult } from './source.ts'
import type { CyCc0Fetch } from './source.ts'
export type AudioSource = {
  source: CyCc0Fetch
  probeAudio: (bytes: Buffer) => Promise<{ durationSeconds: number }>
  now?: () => Date
}

function normalizedContentType(value: string | readonly string[] | undefined): string {
  const raw = typeof value === 'string' ? value : ''
  return raw.split(';', 1)[0]!.trim().toLowerCase()
}

function normalizedContentLength(value: string | readonly string[] | undefined): number | null {
  const raw = typeof value === 'string' ? value : value?.[0]
  if (raw === undefined) return null
  if (!/^\d{1,12}$/u.test(raw)) return Number.NaN
  const parsed = Number(raw)
  return Number.isSafeInteger(parsed) ? parsed : Number.NaN
}

export function transientStatus(status: number): boolean {
  return (
    status === 401 || status === 403 || status === 408 || status === 425 || status === 429 || status >= 500
  )
}

type FileInput = {
  pageUrl: string
  title: string
  author: string
  words: readonly CyCc0SearchWord[]
  file: NonNullable<ReturnType<typeof parseSoundPage>>['files'][number]
  previous: readonly CyCc0CatalogEntry[]
}
function validFile(response: CyCc0FetchResult, input: FileInput, maxAudioBytes: number, digest: string) {
  const contentType = normalizedContentType(response.headers['content-type'])
  if (contentType !== input.file.contentType || !hasSignature(contentType, response.bytes)) return false
  if (response.bytes.length < 1 || response.bytes.length > maxAudioBytes) return false
  const declaredLength = normalizedContentLength(response.headers['content-length'])
  if (declaredLength !== null && declaredLength !== response.bytes.length) return false
  if (input.file.bytes !== undefined && input.file.bytes !== response.bytes.length) return false

  return (input.file.sha256 ?? digest) === digest
}
export async function importFile(
  options: AudioSource,
  maxAudioBytes: number,
  input: FileInput,
): Promise<{ ok: true; entry: CyCc0CatalogEntry; bytes: Buffer } | { ok: false; transient: boolean }> {
  let response: CyCc0FetchResult
  try {
    response = await options.source.get(input.file.url)
  } catch {
    return { ok: false, transient: true }
  }
  if (response.status !== 200) return { ok: false, transient: transientStatus(response.status) }
  const digest = sha256(response.bytes)
  if (!validFile(response, input, maxAudioBytes, digest)) return { ok: false, transient: false }
  let durationSeconds: number
  try {
    const probed = await options.probeAudio(response.bytes)
    if (!validDuration(probed.durationSeconds)) return { ok: false, transient: false }
    durationSeconds = Math.round(probed.durationSeconds * 1000) / 1000
  } catch {
    return { ok: false, transient: false }
  }
  const assetId = 'cycc0_' + sha256(input.pageUrl + '\0' + input.file.url).slice(0, 24)
  const versionId = 'cycc0_' + sha256(assetId + '\0' + digest).slice(0, 24)
  const existing = input.previous.find((entry) => entry.assetId === assetId && entry.versionId === versionId)
  return {
    ok: true,
    bytes: response.bytes,
    entry: {
      assetId,
      versionId,
      pageUrl: input.pageUrl,
      downloadUrl: input.file.url,
      title: input.title,
      author: input.author,
      license: 'CC0-1.0',
      licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      reviewStatus: 'approved',
      format: input.file.format,
      contentType: input.file.contentType,
      bytes: response.bytes.length,
      sha256: digest,
      durationSeconds,
      terms: [...input.words].sort(),
      kinds: kindsForWords(input.words),
      usageScope: 'cy-action-effect',
      verifiedAt: existing?.verifiedAt ?? (options.now?.() ?? new Date()).toISOString(),
    },
  }
}
function validDuration(v: number) {
  return v >= 0.001 && v <= 5
}

function hasSignature(type: string, bytes: Buffer) {
  if (type === 'audio/wav')
    return bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WAVE'
  return bytes.toString('latin1', 0, 3) === 'ID3' || (bytes[0] === 255 && (bytes[1]! & 224) === 224)
}
