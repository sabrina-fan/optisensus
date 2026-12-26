export const STUDIO_SCRIPT = '今天天气很好。今天天气很好。'
export const STUDIO_REVISED_SCRIPT = '今天天气很好。今天天气很好！'
const STUDIO_TITLE = '合成图书'

function utf16BeHex(text: string): string {
  return Buffer.from(text, 'utf16le').swap16().toString('hex').toUpperCase()
}

function studioPageTexts(): string[] {
  const front = [
    '合成图书\n版权说明\n本书仅用于自动化测试。',
    '目录\n第一节 实操步骤与目录承接\n第二节 书页选稿与配音对齐\n第三节 锁定快照与排版确认',
    '前言\n这是一本合成书，所有内容均为测试生成的示例文字。',
  ]
  const page4 = [
    '第一节 实操步骤与目录承接',
    '准备做图书内容时，可以先按实操步骤拆解目录，让每一页都能回答一个具体问题。',
    '第一步，明确读者最需要解决的问题，并把问题写成一句清楚的开场，避免空泛口号。',
    '第二步，从书页里找出可以直接执行的方法，不要只抄概念，要写清楚动作、顺序和检查点。',
    '第三步，把书中案例改写成自己的表达，再用目录承接，让读者知道下一步该翻到哪一节。',
    '第四步，完成初稿后逐段朗读，检查句子是否顺口，标点是否清楚，并把长句拆成短句。',
    '第五步，保留每一页的引用依据，方便之后核对书页和目录，避免把不同章节的内容混在一起。',
  ].join('\n')
  const page5 = [
    '第二节 书页选稿与配音对齐',
    '写出基础稿之后，需要核对选稿依据、口播时长与字幕顺序，确保内容可以直接朗读。',
    '实操步骤一，先按页挑选候选稿，保留标题、正文摘录和引用页码，避免脱离原书页。',
    '实操步骤二，上传合成配音并绑定文案，按口播时间轴逐词对齐字幕，检查每一句的起止帧。',
    '实操步骤三，锁定输入快照，把文案摘要、配音摘要与字幕时间一起保存，防止串改。',
    '实操步骤四，生成三套排版方案，逐套检查预览画面，再选择一套进入确认和成片渲染。',
    '核对清单包括书页编号、引用摘录、字幕起止时间和配音时长，全部一致后再进入下一步。',
  ].join('\n')
  const page6 = [
    '第三节 锁定快照与排版确认',
    '成片之前必须确认当前版本的排版，任何文案或配音变化都要重新绑定并重新审批。',
    '实操步骤一，修改文案后提示受影响的对齐结果，保留原音频文件，不要裁掉音频尾部。',
    '实操步骤二，重新绑定配音并生成新的字幕时间，检查旧审批已经失效且不能直接发布。',
    '实操步骤三，重新生成三套排版并选择其中一套，确认后再渲染可播放的竖屏成片。',
    '实操步骤四，保留旧版导出记录，继续查看历史字幕与工程压缩包，确认新版本另存为新记录。',
    '每次修改都已写入版本记录，方便后续追溯到具体书页、文案、配音与审批时间。',
  ].join('\n')
  return [...front, page4, page5, page6]
}

function wrappedStudioLines(text: string): string[] {
  return text.split('\n').flatMap((line) => {
    const chars = Array.from(line)
    const wrapped: string[] = []
    for (let start = 0; start < chars.length; start += 28) {
      wrapped.push(chars.slice(start, start + 28).join(''))
    }
    return wrapped.length > 0 ? wrapped : ['']
  })
}

function studioPageContent(text: string, cidOf: Map<string, number>): string {
  const lines = wrappedStudioLines(text)
  let content = lines.length > 42 ? 'BT /F1 10 Tf 40 760 Td 12 TL\n' : 'BT /F1 12 Tf 40 760 Td 18 TL\n'
  for (const [index, line] of lines.entries()) {
    const lineHex = Array.from(line)
      .map((char) => cidOf.get(char)!)
      .map((cid) => cid.toString(16).padStart(4, '0'))
      .join('')
    content += index === 0 ? `<${lineHex}> Tj\n` : `T* <${lineHex}> Tj\n`
  }
  return content + 'ET'
}

function studioToUnicode(allChars: string[]): string {
  const bf = allChars
    .map((char, index) => {
      const cid = (100 + index).toString(16).padStart(4, '0').toUpperCase()
      return `<${cid}> <${utf16BeHex(char)}>`
    })
    .join('\n')
  return (
    '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n' +
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n' +
    '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n' +
    '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n' +
    `${allChars.length} beginbfchar\n${bf}\nendbfchar\n` +
    'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend'
  )
}

function studioFontObjects(
  ids: { fontId: number; descriptorId: number; descendantId: number; cmapId: number },
  toUnicode: string,
): Record<number, string> {
  return {
    [ids.fontId]: `<< /Type /Font /Subtype /Type0 /BaseFont /SyntheticCJK /Encoding /Identity-H /DescendantFonts [${ids.descendantId} 0 R] /ToUnicode ${ids.cmapId} 0 R >>`,
    [ids.descriptorId]:
      '<< /Type /FontDescriptor /FontName /SyntheticCJK /Flags 4 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>',
    [ids.descendantId]: `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /SyntheticCJK /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${ids.descriptorId} 0 R /DW 1000 >>`,
    [ids.cmapId]: `<< /Length ${Buffer.byteLength(toUnicode)} >>\nstream\n${toUnicode}\nendstream`,
  }
}

export function studioPdf(texts = studioPageTexts()): Buffer {
  const allChars = [...new Set(texts.join(''))]
  const cidOf = new Map(allChars.map((char, index) => [char, 100 + index]))
  const objects: string[] = []
  const add = (body: string): number => {
    objects.push(body)
    return objects.length
  }
  const catalogId = add('')
  const pagesId = add('')
  const fontId = add('')
  const descriptorId = add('')
  const descendantId = add('')
  const cmapId = add('')
  const pageIds: number[] = []
  for (const text of texts) {
    const content = studioPageContent(text, cidOf)
    const contentId = add(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`)
    const pageId = add(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 600 800] ` +
        `/Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    )
    pageIds.push(pageId)
  }
  const fontObjects = studioFontObjects(
    { fontId, descriptorId, descendantId, cmapId },
    studioToUnicode(allChars),
  )
  for (const [id, body] of Object.entries(fontObjects)) objects[Number(id) - 1] = body
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`
  objects[pagesId - 1] =
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`
  const infoId = add(`<< /Title <FEFF${utf16BeHex(STUDIO_TITLE)}> /Author <FEFF${utf16BeHex('合成作者')}> >>`)
  const pdf = { value: '%PDF-1.4\n' }
  const offsets: number[] = [0]
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(pdf.value))
    pdf.value += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`
  }
  const xref = Buffer.byteLength(pdf.value)
  pdf.value += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let index = 1; index <= objects.length; index += 1) {
    pdf.value += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`
  }
  pdf.value +=
    `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\n` +
    `startxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf.value, 'latin1')
}

export function syntheticSpeechWav(durationSeconds = 8.4, sampleRate = 16000): Buffer {
  const samples = Math.round(durationSeconds * sampleRate)
  const dataSize = samples * 2
  const bytes = Buffer.alloc(44 + dataSize)
  bytes.write('RIFF', 0, 'ascii')
  bytes.writeUInt32LE(36 + dataSize, 4)
  bytes.write('WAVE', 8, 'ascii')
  bytes.write('fmt ', 12, 'ascii')
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(sampleRate, 24)
  bytes.writeUInt32LE(sampleRate * 2, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36, 'ascii')
  bytes.writeUInt32LE(dataSize, 40)
  for (let index = 0; index < samples; index += 1) {
    const value = Math.round(Math.sin((2 * Math.PI * 220 * index) / sampleRate) * 2400)
    bytes.writeInt16LE(value, 44 + index * 2)
  }
  return bytes
}
