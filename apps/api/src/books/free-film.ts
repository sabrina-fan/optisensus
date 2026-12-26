import { storyboard } from './creation-free-storyboard.ts'
import { partnerPages, layoutGuide, type FreeReservation } from './creation-free-reservation.ts'
import type { FreeDirection, FreeModelOutput } from './creation-types.ts'
import type { StudioDraft, StudioScene } from './studio-types.ts'
import type { BookDetailRecord } from './types.ts'
import { BookError } from './errors.ts'

// CY-Studio @23c216bd book_story.py, page_map and place_pages.
// Infer a common front-matter offset only from standalone header/footer numbers.
function pageOffsets(pages: BookDetailRecord['pages']) {
  const offsets = new Map<number, Set<number>>()
  for (const { page, text } of pages) {
    const lines = text.trim().split(/\r?\n/u)
    for (const line of [...lines.slice(0, 3), ...lines.slice(-2)]) {
      if (!/^[1-9]\d{0,3}$/u.test(line.trim())) continue
      const offset = page - Number(line)
      if (offset < 0 || offset > 60) continue
      const matches = offsets.get(offset) ?? new Set<number>()
      matches.add(page)
      offsets.set(offset, matches)
    }
  }
  return offsets
}

function printedNumbers(pages: BookDetailRecord['pages']) {
  const ranked = [...pageOffsets(pages)].sort((a, b) => b[1].size - a[1].size)
  const winner = ranked[0]
  if (!winner || winner[1].size === (ranked[1]?.[1].size ?? 0)) return new Map<number, number>()
  const [offset, labels] = winner
  const infer = labels.size >= Math.max(3, pages.length / 4)
  const result = new Map<number, number>()
  for (const { page } of pages) {
    if (labels.has(page) || (infer && page > offset)) result.set(page, page - offset)
  }
  return result
}

// Book pages are host-owned. A model choice never selects an asset or a URL.
function pagePicker(detail: BookDetailRecord, refs: number[]) {
  const priority = new Set(refs)
  const used = new Map<number, number>()
  const pages = detail.pages.map((p) => ({ page: p.page, text: p.text.slice(0, 4000) }))
  return (text: string, index: number) => {
    const words = Array.from(text.matchAll(/(?=([\p{L}\d]{2}))/gu), (m) => m[1]!).slice(0, 60)
    let best = -Infinity
    let page = 0
    for (const p of pages) {
      if (used.size >= 40 && !used.has(p.page)) continue
      const matches = words.filter((word) => p.text.includes(word)).length
      const score =
        matches * 4 +
        Number(priority.has(p.page)) +
        Number(refs[index] === p.page) -
        (used.get(p.page) ?? 0) * 5 -
        (pages.length > 8 && p.page <= 3 ? 9 : 0)
      if (score > best) {
        best = score
        page = p.page
      }
    }
    if (!page) throw new BookError('BOOK_PAGE_BAD', '本书缺少可渲染的页面。')
    used.set(page, (used.get(page) ?? 0) + 1)
    return page
  }
}

function pageAction(shot: FreeDirection['shots'][number] | undefined, length: number) {
  const at = shot?.at ?? 0
  return { at, hold: shot?.hold || length - at }
}

function captionStyle(choice: FreeDirection['shots'][number] | undefined, partner: boolean) {
  if (partner && (choice?.style !== 'partner' || choice.caption === 'partner')) return 'partner'
  return choice?.caption === 'plain' ? 'plain' : 'home'
}

const movements = ['push', 'pull', 'left', 'right', 'up', 'down'] as const
function pageStyles(design: FreeReservation, direction: FreeDirection, visible: boolean[]) {
  const choices = new Map(direction.shots.map((s) => [s.scene, s]))
  const partners = partnerPages(visible, direction.shots)
  const partner = design.partners.includes(direction.partner) ? direction.partner : design.partners[0]!
  return (index: number, length: number) => {
    const choice = choices.get(index)
    const layout = choice?.style === 'partner' ? partner : design.home
    const caption = captionStyle(choice, partners.has(index))
    const captionLayout = caption === 'plain' ? 'plain' : caption === 'partner' ? partner : design.home
    return { layout, caption, captionLayout, action: pageAction(choice, length) }
  }
}

export function planFreeFilm(
  detail: BookDetailRecord,
  draft: StudioDraft,
  output: FreeModelOutput,
  design: FreeReservation,
) {
  const { scenes, visiblePages } = storyboard(detail.book.title, draft.locked!, design.pace)
  const style = pageStyles(design, output.direction!, visiblePages)
  const palette = layoutGuide(design).本片统一配色
  const pick = pagePicker(detail, draft.pageRefs)
  const printed = printedNumbers(detail.pages)
  const byLabel = new Map([...printed].map(([page, label]) => [label, page]))
  const title = detail.book.title.split(/[：:（(]/u)[0] || detail.book.title
  return scenes.map(({ index, from, to, length, text, keyword, kind, cta }) => {
    const { layout, caption, captionLayout, action } = style(index, length)
    const label = /第\s*(\d{1,4})\s*页/u.exec(text)
    const page = byLabel.get(Number(label?.[1])) ?? pick(text, index)
    const movement = movements[index % movements.length]!
    const scene: StudioScene = {
      id: 'scene-' + (index + 1),
      from,
      to,
      title: keyword || output.name,
      text,
      tokens: keyword ? [keyword] : [],
      motion: 'page-' + movement,
      reason: output.concept.slice(0, 160),
      page,
      media: null,
    }
    const s = {
      kind,
      text,
      keyword,
      title,
      cta,
      linkOffset: 0,
      printedPage: printed.get(page) ?? null,
      mediaType: 'page',
      explain: null,
      role: 'page',
      layout,
      caption,
      ...action,
      palette,
    }
    return {
      scene,
      s,
      movement,
      captionLayout,
    }
  })
}
export type FreeFilm = ReturnType<typeof planFreeFilm>
