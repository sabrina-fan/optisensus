import { authorizationActive, coverOf, entryReferenceAllowed, previewOf } from './domain.ts'
import type { GalleryEntryRecord } from './types.ts'

const COVER_PALETTE = ['#184e77', '#1b4332', '#6a040f', '#3c096c', '#7f5539', '#005f73']
const PREVIEW_BACKGROUNDS = ['#101828', '#1f1b2e', '#12261f', '#2a1a16']

function hashText(value: string): number {
  let hash = 0
  for (let index = 0; index < value.length; index += 1) {
    hash = (Math.imul(hash, 31) + value.charCodeAt(index)) >>> 0
  }
  return hash
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

function clipped(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`
}

function coverSvg(entry: GalleryEntryRecord): string {
  const cover = coverOf(entry)
  const background = COVER_PALETTE[hashText(entry.entryKey) % COVER_PALETTE.length] ?? '#184e77'
  const title = escapeXml(clipped(entry.name, 20))
  const badge = escapeXml(cover.label)
  const meta = escapeXml(clipped(`${entry.entryKey} · ${entry.family || entry.library}`, 30))
  const aria = escapeXml(`${entry.name} ${cover.label} ${entry.entryKey}`)
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" width="320" height="180" role="img" aria-label="' +
      aria +
      '">',
    `<rect width="320" height="180" fill="${background}"/>`,
    '<circle cx="268" cy="42" r="52" fill="#ffffff" fill-opacity="0.10"/>',
    '<rect x="14" y="14" width="86" height="24" rx="12" fill="#0b1220" fill-opacity="0.65"/>',
    `<text x="57" y="30" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#ffffff">${badge}</text>`,
    '<rect x="14" y="120" width="292" height="46" rx="10" fill="#0b1220" fill-opacity="0.55"/>',
    `<text x="24" y="142" font-family="sans-serif" font-size="18" font-weight="700" fill="#ffffff">${title}</text>`,
    `<text x="24" y="159" font-family="sans-serif" font-size="11" fill="#dbeafe">${meta}</text>`,
    '</svg>',
  ].join('')
}

function previewStatus(entry: GalleryEntryRecord, now: Date): string {
  if (!authorizationActive(entry.authorization, now)) return '未授权 · 不可引用'
  return entryReferenceAllowed(entry, now) ? '可引用样片' : '不可作参考片'
}

function previewSvg(entry: GalleryEntryRecord, now: Date): string {
  const preview = previewOf(entry)
  const background =
    PREVIEW_BACKGROUNDS[hashText(`${entry.entryKey}:preview`) % PREVIEW_BACKGROUNDS.length] ?? '#101828'
  const title = escapeXml(clipped(entry.name, 20))
  const sourceLabel = escapeXml(preview?.label ?? '无样片')
  const status = escapeXml(previewStatus(entry, now))
  const meta = escapeXml(clipped(`${entry.entryKey} · ${entry.family || entry.library}`, 30))
  const allowed = entryReferenceAllowed(entry, now)
  const badgeFill = allowed ? '#0f766e' : '#7f1d1d'
  const aria = escapeXml(`${entry.name} ${sourceLabel} ${status}`)
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" width="320" height="180" role="img" aria-label="' +
      aria +
      '">',
    `<rect width="320" height="180" fill="${background}"/>`,
    '<rect x="0" y="0" width="320" height="8" fill="#38bdf8" fill-opacity="0.7"/>',
    '<circle cx="62" cy="78" r="26" fill="#ffffff" fill-opacity="0.16"/>',
    '<path d="M54 65 L80 78 L54 91 Z" fill="#ffffff"/>',
    `<rect x="106" y="22" width="150" height="24" rx="12" fill="${badgeFill}"/>`,
    `<text x="181" y="38" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#ffffff">${status}</text>`,
    `<text x="106" y="72" font-family="sans-serif" font-size="12" fill="#bae6fd">${sourceLabel}</text>`,
    `<text x="106" y="98" font-family="sans-serif" font-size="18" font-weight="700" fill="#ffffff">${title}</text>`,
    '<rect x="14" y="124" width="292" height="42" rx="10" fill="#000000" fill-opacity="0.35"/>',
    `<text x="24" y="150" font-family="sans-serif" font-size="12" fill="#e2e8f0">${meta}</text>`,
    '</svg>',
  ].join('')
}

export function entryMediaSvg(entry: GalleryEntryRecord, field: 'cover' | 'preview', now: Date): string {
  return field === 'cover' ? coverSvg(entry) : previewSvg(entry, now)
}
