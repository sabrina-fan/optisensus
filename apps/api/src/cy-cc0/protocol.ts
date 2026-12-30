import type { CyCc0AudioFormat } from './types.ts'

const OPENGAMEART_ORIGIN = 'https://opengameart.org'
export const CY_CC0_SEARCH_WORDS = ['mouse', 'swish', 'interface'] as const
export type CyCc0SearchWord = (typeof CY_CC0_SEARCH_WORDS)[number]

const CANONICAL_PAGE = /^https:\/\/opengameart\.org\/content\/[a-z0-9][a-z0-9_-]{0,127}$/u
const MAX_SEARCH_RESULTS = 12
const MAX_PAGE_FILES = 8
const CC0_URL = 'https://creativecommons.org/publicdomain/zero/1.0/'

function isSearchWord(value: string): value is CyCc0SearchWord {
  return (CY_CC0_SEARCH_WORDS as readonly string[]).includes(value)
}

export function openGameArtSearchUrl(word: CyCc0SearchWord): string {
  return (
    OPENGAMEART_ORIGIN +
    '/art-search-advanced?keys=' +
    word +
    '&field_art_type_tid%5B%5D=13&field_art_licenses_tid%5B%5D=4'
  )
}

function decodeText(value: string): string {
  return value
    .replace(/<[^>]+>/gu, ' ')
    .replace(/&amp;/gu, '&')
    .replace(/&quot;/gu, '"')
    .replace(/&#39;|&apos;/gu, "'")
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/\s+/gu, ' ')
    .trim()
}

function selectedOption(html: string, value: number, label: string): boolean {
  for (const match of html.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/giu)) {
    const attrs = match[1] ?? ''
    const text = decodeText(match[2] ?? '')
    if (text !== label) continue
    const selected = /(?:^|\s)selected(?:\s*=\s*(?:"selected"|'selected'|selected))?\b/iu.test(attrs)
    const exactValue = new RegExp(`(?:^|\\s)value\\s*=\\s*["']${value}["']`, 'iu').test(attrs)
    if (selected && exactValue) return true
  }
  return false
}

function hasKeywordInput(html: string, word: string): boolean {
  for (const match of html.matchAll(/<input\b([^>]*)>/giu)) {
    const attrs = match[1] ?? ''
    if (
      /(?:^|\s)name\s*=\s*["']keys["']/iu.test(attrs) &&
      new RegExp(`(?:^|\\s)value\\s*=\\s*["']${word}["']`, 'iu').test(attrs)
    )
      return true
  }
  return false
}

export function parseSearchResults(word: CyCc0SearchWord, html: string): readonly string[] {
  html = visibleMarkup(html)
  if (!searchEvidenceValid(word, html)) return []
  const urls: string[] = []
  const seen = new Set<string>()
  for (const match of html.matchAll(
    /<span\b[^>]*class="[^"]*\bart-preview-title\b[^"]*"[^>]*>([\s\S]*?)<\/span>/giu,
  )) {
    for (const anchor of (match[1] ?? '').matchAll(/<a\b[^>]*\shref="([^"]+)"[^>]*>/giu)) {
      const href = anchor[1] ?? ''
      if (!/^\/content\/[a-z0-9][a-z0-9_-]{0,127}$/u.test(href)) continue
      const url = OPENGAMEART_ORIGIN + href
      if (seen.has(url)) continue
      seen.add(url)
      urls.push(url)
      if (urls.length === MAX_SEARCH_RESULTS) return urls
    }
  }
  return urls
}

export function searchEvidenceValid(word: CyCc0SearchWord, html: string): boolean {
  html = visibleMarkup(html)
  return (
    hasKeywordInput(html, word) && selectedOption(html, 13, 'Sound Effect') && selectedOption(html, 4, 'CC0')
  )
}

type CyCc0PageFile = {
  url: string
  fileName: string
  format: CyCc0AudioFormat
  contentType: 'audio/wav' | 'audio/mpeg'
  declaredAudio?: true
  bytes?: number
  sha256?: string
}

export type CyCc0SoundPage = {
  title: string
  author: string
  license: 'CC0-1.0'
  licenseUrl: typeof CC0_URL
  words: readonly CyCc0SearchWord[]
  files: readonly CyCc0PageFile[]
}

function nestedField(html: string, name: string): string | undefined {
  const className = `field-name-${name}`
  for (const match of html.matchAll(/<div\b([^>]*)>/giu)) {
    const attrs = match[1] ?? ''
    const classMatch = /(?:^|\s)class\s*=\s*["']([^"']*)["']/iu.exec(attrs)
    if (!classMatch?.[1]?.split(/\s+/u).includes(className)) continue
    const start = (match.index ?? 0) + match[0].length
    let depth = 1
    const tags = /<\/?div\b[^>]*>/giu
    tags.lastIndex = start
    for (let tag = tags.exec(html); tag; tag = tags.exec(html)) {
      if (tag[0].startsWith('</')) depth -= 1
      else depth += 1
      if (depth === 0) return html.slice(start, tag.index)
    }
    return undefined
  }
  return undefined
}

function titleOf(html: string): string {
  const body = nestedField(html, 'title')
  const match =
    body === undefined
      ? /<h1\b[^>]*class="[^"]*\bpage-title\b[^"]*"[^>]*>([\s\S]*?)<\/h1>/iu.exec(html)
      : /<h2\b[^>]*>([\s\S]*?)<\/h2>/iu.exec(body)
  return decodeText(match?.[1] ?? '')
}

function authorOf(html: string): string {
  const submitter = nestedField(html, 'author-submitter')
  const body = submitter ?? nestedField(html, 'field-art-author')
  if (!body) return ''
  const anchor = /<a\b[^>]*>([\s\S]*?)<\/a>/iu.exec(body)
  return decodeText(anchor?.[1] ?? (submitter === undefined ? body : ''))
}

function withoutLabel(body: string) {
  return body.replace(/<div\s+class=["']field-label["']\s*>[^<]*<\/div>/iu, '')
}

function licenseOf(html: string): boolean {
  const fields = html.match(/<div\b[^>]*\sclass=["'][^"']*\bfield-name-field-art-licenses?\b[^"']*["']/giu)
  if (fields === null || fields.length !== 1) return false
  const plural = nestedField(html, 'field-art-licenses')
  const body = plural ?? nestedField(html, 'field-art-license')
  if (!body) return false
  const anchors = [...body.matchAll(/<a\s+([^>]*)>([\s\S]*?)<\/a>/giu)]
  if (anchors.length !== 1) return false
  const anchor = anchors[0]!
  const attrs = anchor[1]!
  const inner = anchor[2]!
  const href = attribute(attrs, 'href')
  if (plural === undefined)
    return (
      href === CC0_URL && /^CC0(?: 1\.0)?$/u.test(decodeText(inner)) && decodeText(body) === decodeText(inner)
    )
  return validLicenseBadge(body, inner, href)
}

function validLicenseBadge(body: string, inner: string, href: string | undefined) {
  if (href !== CC0_URL && href !== 'http://creativecommons.org/publicdomain/zero/1.0/') return false
  const badges = [...inner.matchAll(/<div\s+class=["']license-name["']\s*>([^<]*)<\/div>/giu)]
  return badges.length === 1 && badges[0]?.[1]?.trim() === 'CC0' && decodeText(withoutLabel(body)) === 'CC0'
}

function soundTypeOf(html: string): boolean {
  const body = nestedField(html, 'field-art-type')
  return body !== undefined && decodeText(withoutLabel(body)) === 'Sound Effect'
}

function attribute(attrs: string, key: string) {
  const matches = [...attrs.matchAll(/(?:^|\s)([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu)].filter(
    (match) => match[1]?.toLowerCase() === key,
  )
  if (matches.length !== 1) return undefined
  return matches[0]![2] ?? matches[0]![3]
}

function safeInteger(value: string | undefined): number | undefined {
  if (value === undefined || !/^[1-9]\d{0,9}$/u.test(value)) return undefined
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : undefined
}

function pageFiles(html: string): readonly CyCc0PageFile[] {
  const body = nestedField(html, 'field-art-files')
  if (!body) return []
  const files: CyCc0PageFile[] = []
  const seen = new Set<string>()
  for (const match of body.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/giu)) {
    const attrs = match[1] ?? ''
    const file = parseFile(attrs, decodeText(match[2] ?? ''))
    if (!file || seen.has(file.url)) continue
    seen.add(file.url)
    files.push(file)
    if (files.length === MAX_PAGE_FILES) break
  }
  return files
}

function judgeFileName(fileName: string, extension: string): boolean {
  if (
    !fileName ||
    fileName.length > 160 ||
    fileName.includes('/') ||
    fileName.includes('\\') ||
    !fileName.toLowerCase().endsWith('.' + extension)
  )
    return true
  return /[\p{Cc}<>"']/u.test(fileName)
}

export function parseSoundPage(
  url: string,
  html: string,
  queriedWords: readonly CyCc0SearchWord[],
): CyCc0SoundPage | null {
  if (!CANONICAL_PAGE.test(url)) return null
  html = visibleMarkup(html)
  const title = titleOf(html)
  const author = authorOf(html)
  if (!validCredit(title, author)) return null
  if (!soundTypeOf(html) || !licenseOf(html)) return null
  const words = queriedWords.filter(isSearchWord)
  if (!words.length) return null
  const tags = nestedField(html, 'field-art-tags')
  const evidence = (title + ' ' + decodeText(tags ?? '')).toLowerCase()
  const matched = words.filter((word) => new RegExp(`\\b${word}\\b`, 'u').test(evidence))
  if (!matched.length) return null
  const files = pageFiles(html)
  if (!files.length) return null
  return { title, author, license: 'CC0-1.0', licenseUrl: CC0_URL, words: matched, files }
}

export function kindsForWords(
  words: readonly CyCc0SearchWord[],
): readonly ('tap' | 'swipe' | 'pop' | 'chime')[] {
  const kinds = new Set<'tap' | 'swipe' | 'pop' | 'chime'>()
  for (const word of words) {
    if (word === 'mouse') kinds.add('tap')
    if (word === 'swish') kinds.add('swipe')
    if (word === 'interface') {
      kinds.add('pop')
      kinds.add('chime')
    }
  }
  return [...kinds]
}

function parseFile(attrs: string, fileName: string): CyCc0PageFile | null {
  const url = fileUrl(attrs)
  if (!url) return null
  const canonical = url.href
  const extension = /\.(wav|mp3)$/iu.exec(url.pathname)?.[1]?.toLowerCase()
  if (!extension || judgeFileName(fileName, extension)) return null
  const claims = fileClaims(attrs, extension)
  if (!claims) return null
  return {
    url: canonical,
    fileName,
    format: extension === 'wav' ? 'wav' : 'mp3',
    contentType: extension === 'wav' ? 'audio/wav' : 'audio/mpeg',
    ...claims,
  }
}
function fileClaims(attrs: string, extension: string) {
  const size = safeInteger(attribute(attrs, 'data-size'))
  const digest = attribute(attrs, 'data-sha256')?.toLowerCase()
  if (/(?:^|\s)data-size\b/iu.test(attrs) && !size) return null
  if (/(?:^|\s)data-sha256\b/iu.test(attrs) && !/^[a-f0-9]{64}$/u.test(digest ?? '')) return null
  const declaration = audioDeclaration(attrs, extension, size)
  if (!declaration) return null
  return { ...declaration, ...(digest === undefined ? {} : { sha256: digest }) }
}

function audioDeclaration(attrs: string, extension: string, size: number | undefined) {
  if (!/(?:^|\s)type\b/iu.test(attrs)) return size === undefined ? {} : { bytes: size }
  const mime = (attribute(attrs, 'type') ?? '').trim().toLowerCase()
  const match = /^audio\/(wav|x-wav|mpeg|mp3)\s*;\s*length\s*=\s*(\d+)$/u.exec(mime)
  if (!match) return null
  const format = match[1]!.endsWith('wav') ? 'wav' : 'mp3'
  const bytes = safeInteger(match[2])
  if (extension !== format || !bytes || (size !== undefined && size !== bytes)) return null
  return { declaredAudio: true as const, bytes }
}

function validCredit(title: string, author: string) {
  return title && title.length <= 200 && author && author.length <= 120
}

function fileUrl(attrs: string) {
  const href = attribute(attrs, 'href')
  if (
    !href ||
    !/^(?:https:\/\/opengameart\.org)?\/sites\/default\/files\/[\w./-]{1,190}$/u.test(href) ||
    href.includes('..')
  )
    return null
  return new URL(href, OPENGAMEART_ORIGIN)
}

function visibleMarkup(html: string) {
  return html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/giu, '')
}
