import { degrees, PDFDocument, PDFName, PDFString } from 'pdf-lib'

// 非嵌入的中文 Type0 字体，没有 ToUnicode，须通过预定义 CMap 解码。
export async function chineseBookPdf() {
  const doc = await PDFDocument.create()
  const ctx = doc.context
  const font = ctx.register(
    ctx.obj({
      Type: 'Font',
      Subtype: 'Type0',
      BaseFont: 'Heiti',
      Encoding: 'UniGB-UTF16-H',
      DescendantFonts: [
        {
          Type: 'Font',
          Subtype: 'CIDFontType0',
          BaseFont: 'Heiti',
          CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('GB1'), Supplement: 5 },
          FontDescriptor: {
            Type: 'FontDescriptor',
            FontName: 'Heiti',
            Flags: 4,
            FontBBox: [-200, -200, 1200, 1200],
            ItalicAngle: 0,
            Ascent: 1000,
            Descent: -200,
            StemV: 80,
          },
        },
      ],
    }),
  )
  const page = doc.addPage([600, 800])
  page.node.set(PDFName.of('Resources'), ctx.obj({ Font: { F1: font } }))
  page.node.addContentStream(ctx.register(ctx.stream('BT /F1 48 Tf 72 700 Td <4E0068EE> Tj ET')))
  const scan = doc.addPage([600, 800])
  scan.setRotation(degrees(90))
  const pixel = await doc.embedPng(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  )
  scan.drawImage(pixel, { x: 20, y: 20, width: 100, height: 100 })
  return Buffer.from(await doc.save())
}
