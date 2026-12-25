import { docxParagraphs } from './manuscript-xml.ts'
import { readZipEntry, ZipReadError } from './manuscript-zip.ts'
import type {
  ManuscriptFileFormat,
  ManuscriptImportErrorCode,
  ManuscriptImportResult,
  ManuscriptSourceDraft,
} from './manuscript-types.ts'

const MAX_FILE_BYTES = 12_000_000
const MAX_DOCX_XML_BYTES = 16_000_000
const MAX_TEXT_CHARS = 40_000

const MESSAGES: Readonly<Record<ManuscriptImportErrorCode, string>> = {
  'file-size': '文案文件为空或超过 12 MB。',
  'short-read': '文案没有上传完整，请重试。',
  'unsupported-format': '文案支持 TXT、MD 或 DOCX。',
  'docx-too-large': '文档过大，请只粘贴本条视频的文案。',
  'docx-unsafe': '请使用标准 Word 文档。',
  'docx-unreadable': '无法读取这个 Word 文档，请另存为 DOCX 或粘贴文案。',
  'decode-failed': '无法读取文案，请另存为 UTF-8。',
  'text-invalid': '请提供有文字的文案，每条最多 4 万字。',
}

class ImportError extends Error {
  readonly code: ManuscriptImportErrorCode

  constructor(code: ManuscriptImportErrorCode) {
    super(MESSAGES[code])
    this.code = code
  }
}

function failure(code: ManuscriptImportErrorCode): ManuscriptImportResult {
  return { ok: false, error: { code, message: MESSAGES[code] } }
}

export function codePointCount(text: string): number {
  return Array.from(text).length
}

function paragraphTexts(text: string): string[] {
  const paragraphs: string[] = []
  for (const line of text.split(/\r\n|\r|\n/u)) {
    const trimmed = line.trim()
    if (trimmed.length > 0) paragraphs.push(trimmed)
  }
  return paragraphs
}

function hasUnsafeMarkup(xml: Uint8Array): boolean {
  const lowered = new Uint8Array(xml.length)
  for (let index = 0; index < xml.length; index += 1) {
    const byte = xml[index] ?? 0
    lowered[index] = byte >= 65 && byte <= 90 ? byte + 32 : byte
  }
  const patternA = new TextEncoder().encode('<!doctype')
  const patternB = new TextEncoder().encode('<!entity')
  const contains = (pattern: Uint8Array): boolean => {
    for (let start = 0; start + pattern.length <= lowered.length; start += 1) {
      let matched = true
      for (let offset = 0; offset < pattern.length; offset += 1) {
        if (lowered[start + offset] !== pattern[offset]) {
          matched = false
          break
        }
      }
      if (matched) return true
    }
    return false
  }
  return contains(patternA) || contains(patternB)
}

async function docxTextFor(bytes: Uint8Array): Promise<string> {
  let xmlBytes: Uint8Array | undefined
  try {
    xmlBytes = await readZipEntry(bytes, 'word/document.xml', MAX_DOCX_XML_BYTES)
  } catch (error) {
    if (error instanceof ZipReadError && error.kind === 'too-large') {
      throw new ImportError('docx-too-large')
    }
    throw new ImportError('docx-unreadable')
  }
  if (!xmlBytes) throw new ImportError('docx-unreadable')
  if (hasUnsafeMarkup(xmlBytes)) throw new ImportError('docx-unsafe')
  let xml: string
  try {
    xml = new TextDecoder('utf-8', { fatal: true }).decode(xmlBytes)
  } catch {
    throw new ImportError('docx-unreadable')
  }
  try {
    return docxParagraphs(xml).join('\n')
  } catch {
    throw new ImportError('docx-unreadable')
  }
}

function decodeWith(bytes: Uint8Array, encoding: string): string | undefined {
  try {
    const decoded = new TextDecoder(encoding, { fatal: true }).decode(bytes)
    return decoded.startsWith('\ufeff') ? decoded.slice(1) : decoded
  } catch {
    return undefined
  }
}

function bomEncodingOf(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | undefined {
  if (bytes.length < 2) return undefined
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le'
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be'
  return undefined
}

function decodeBomText(bytes: Uint8Array, encoding: 'utf-16le' | 'utf-16be'): string {
  const decoded = decodeWith(bytes, encoding)
  if (decoded === undefined) throw new ImportError('decode-failed')
  return decoded
}

function textForBytes(bytes: Uint8Array): string {
  const bom = bomEncodingOf(bytes)
  if (bom) return decodeBomText(bytes, bom)
  const utf8 = decodeWith(bytes, 'utf-8')
  if (utf8 !== undefined) return utf8
  const gb18030 = decodeWith(bytes, 'gb18030')
  if (gb18030 !== undefined) return gb18030
  throw new ImportError('decode-failed')
}

function formatOf(fileName: string): ManuscriptFileFormat | undefined {
  const lower = fileName.toLowerCase()
  if (lower.endsWith('.docx')) return 'docx'
  if (lower.endsWith('.txt')) return 'txt'
  if (lower.endsWith('.md')) return 'md'
  return undefined
}

async function textForBytesOf(format: ManuscriptFileFormat, bytes: Uint8Array): Promise<string> {
  if (format === 'docx') return docxTextFor(bytes)
  return textForBytes(bytes)
}

function validateRawText(raw: string): string {
  if (raw.includes('\u0000') || codePointCount(raw) > MAX_TEXT_CHARS || raw.trim().length === 0) {
    throw new ImportError('text-invalid')
  }
  return raw.trim()
}

function sourceDraftOf(
  format: ManuscriptFileFormat | 'paste',
  fileName: string,
  byteSize: number,
  text: string,
): ManuscriptSourceDraft {
  const parsedBy = format === 'paste' ? 'paste' : 'browser'
  return {
    format,
    fileName,
    byteSize,
    parsedBy,
    text,
    paragraphs: paragraphTexts(text),
    charCount: codePointCount(text),
  }
}

export async function parseManuscriptFile(
  bytes: Uint8Array,
  fileName: string,
  expectedByteSize?: number,
): Promise<ManuscriptImportResult> {
  const declared = expectedByteSize ?? bytes.byteLength
  if (!(declared > 0 && declared <= MAX_FILE_BYTES)) return failure('file-size')
  if (bytes.byteLength !== declared) return failure('short-read')
  const format = formatOf(fileName)
  if (!format) return failure('unsupported-format')
  try {
    const raw = await textForBytesOf(format, bytes)
    const text = validateRawText(raw)
    return { ok: true, source: sourceDraftOf(format, fileName, bytes.byteLength, text) }
  } catch (error) {
    if (error instanceof ImportError) return failure(error.code)
    if (format === 'docx') return failure('docx-unreadable')
    return failure('decode-failed')
  }
}

export function pasteManuscript(raw: string): ManuscriptImportResult {
  try {
    const text = validateRawText(raw)
    if (codePointCount(text) > MAX_TEXT_CHARS) throw new ImportError('text-invalid')
    const byteSize = new TextEncoder().encode(text).byteLength
    return { ok: true, source: sourceDraftOf('paste', '粘贴文案', byteSize, text) }
  } catch (error) {
    if (error instanceof ImportError) return failure(error.code)
    return failure('text-invalid')
  }
}
