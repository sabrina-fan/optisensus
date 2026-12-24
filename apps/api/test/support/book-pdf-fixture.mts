export type PdfFixtureOptions = {
  pageCount?: number
  title?: string | null
  author?: string | null
  rotatePage?: number
  rotateAngle?: number
  badPage?: { page: number; box: string }
}

function escapeLiteral(text: string): string {
  return text.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)')
}

function hexUtf16Be(text: string): string {
  const little = Buffer.from(`\uFEFF${text}`, 'utf16le')
  const swapped = Buffer.alloc(little.length)
  for (let index = 0; index + 1 < little.length; index += 2) {
    swapped[index] = little[index + 1]!
    swapped[index + 1] = little[index]!
  }
  return swapped.toString('hex').toUpperCase()
}

function infoString(text: string): string {
  if (/^[\x20-\x7e]*$/u.test(text)) return `(${escapeLiteral(text)})`
  return `<${hexUtf16Be(text)}>`
}

function pageContent(page: number): string {
  const text = `Synthetic page ${page} content`
  const color = ['1 0 0', '0 0.6 0', '0 0 1'][(page - 1) % 3]
  return `BT /F1 24 Tf 72 700 Td (${text}) Tj ET\n${color} rg 20 20 120 60 re f`
}

function pageBox(options: PdfFixtureOptions, page: number): string {
  if (options.badPage?.page === page) return options.badPage.box
  return '[0 0 600 800]'
}

function pageRotation(options: PdfFixtureOptions, page: number): string {
  if (options.rotatePage !== page) return ''
  return ` /Rotate ${options.rotateAngle ?? 90}`
}

function infoObject(options: PdfFixtureOptions): string | undefined {
  const entries: string[] = []
  const title = options.title === undefined ? 'Synthetic Six Page Book' : options.title
  const author = options.author === undefined ? 'Synthetic Author' : options.author
  if (title !== null) entries.push(`/Title ${infoString(title)}`)
  if (author !== null) entries.push(`/Author ${infoString(author)}`)
  return entries.length > 0 ? `<< ${entries.join(' ')} >>` : undefined
}

function buildObjects(options: PdfFixtureOptions): string[] {
  const objects: string[] = []
  const add = (body: string): number => {
    objects.push(body)
    return objects.length
  }
  const catalogId = add('')
  const pagesId = add('')
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  const pageIds: number[] = []
  const pageCount = options.pageCount ?? 6
  for (let page = 1; page <= pageCount; page += 1) {
    const content = pageContent(page)
    const contentId = add(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`)
    const pageId = add(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox ${pageBox(options, page)} ` +
        `/Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R` +
        `${pageRotation(options, page)} >>`,
    )
    pageIds.push(pageId)
  }
  const info = infoObject(options)
  const infoId = info === undefined ? undefined : add(info)
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`
  objects[pagesId - 1] =
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`
  return objects.concat(`${catalogId}|${pagesId}|${infoId ?? ''}`)
}

export function buildPdfFixture(options: PdfFixtureOptions = {}): Buffer {
  const built = buildObjects(options)
  const meta = built.pop()!.split('|')
  const catalogId = Number(meta[0])
  const infoId = meta[2] ? Number(meta[2]) : undefined
  let pdf = '%PDF-1.4\n'
  const offsets: number[] = [0]
  for (let index = 0; index < built.length; index += 1) {
    offsets.push(Buffer.byteLength(pdf))
    pdf += `${index + 1} 0 obj\n${built[index]}\nendobj\n`
  }
  const xref = Buffer.byteLength(pdf)
  pdf += `xref\n0 ${built.length + 1}\n0000000000 65535 f \n`
  for (let index = 1; index <= built.length; index += 1) {
    pdf += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`
  }
  const infoPart = infoId === undefined ? '' : ` /Info ${infoId} 0 R`
  pdf +=
    `trailer\n<< /Size ${built.length + 1} /Root ${catalogId} 0 R${infoPart} >>\n` +
    `startxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}

export function sixPagePdf(): Buffer {
  return buildPdfFixture({ pageCount: 6, rotatePage: 5, rotateAngle: 90 })
}

export function encryptedPdf(): Buffer {
  const content = 'BT /F1 24 Tf 72 700 Td (Secret) Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] ' +
      '/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Filter /Standard /V 1 /R 2 /O <${'AA'.repeat(32)}> /U <${'BB'.repeat(32)}> /P -4 >>`,
  ]
  let pdf = '%PDF-1.4\n'
  const offsets: number[] = [0]
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(pdf))
    pdf += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`
  }
  const xref = Buffer.byteLength(pdf)
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let index = 1; index <= objects.length; index += 1) {
    pdf += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`
  }
  pdf +=
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Encrypt 6 0 R ` +
    `/ID [<${'11'.repeat(16)}> <${'11'.repeat(16)}>] >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}

export function corruptPdf(): Buffer {
  return Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n', 'latin1')
}
