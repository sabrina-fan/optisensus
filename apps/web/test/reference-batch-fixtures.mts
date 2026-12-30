import { readFileSync, readdirSync } from 'node:fs'
import { bundle } from './business-host-support.mts'
import { buildZip, type ZipFixtureEntry } from './support/manuscript-zip-fixture.mts'

export function part(name: string, xml: string): ZipFixtureEntry {
  return { name, data: new TextEncoder().encode(xml), deflate: true }
}
const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const relations = 'http://schemas.openxmlformats.org/package/2006/relationships'
const escapeXml = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

export async function workbook(rows: string[][], extra: ZipFixtureEntry[] = [], tail = '') {
  const headers = rows[0] ?? []
  const sheet = rows
    .map((row, i) => {
      const cells = row.map((v, j) => {
        const ref = String.fromCharCode(65 + j) + (i + 1)
        if (i === 0) return `<c r="${ref}" t="s"><v>${j}</v></c>`
        return v ? `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(v)}</t></is></c>` : ''
      })
      return `<row r="${i + 1}">${cells.join('')}</row>`
    })
    .join('')
  return buildZip([
    part(
      '[Content_Types].xml',
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`,
    ),
    part(
      '_rels/.rels',
      `<Relationships xmlns="${relations}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    part(
      'xl/workbook.xml',
      `<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="资料" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    ),
    part(
      'xl/_rels/workbook.xml.rels',
      `<Relationships xmlns="${relations}"><Relationship Id="rId2" Type="${rel}/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${rel}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
    ),
    part(
      'xl/sharedStrings.xml',
      `<sst xmlns="${ns}">${headers.map((h) => '<si><t>' + escapeXml(h) + '</t></si>').join('')}</sst>`,
    ),
    part(
      'xl/worksheets/sheet2.xml',
      `<worksheet xmlns="${ns}"><sheetData>${sheet}${tail}</sheetData></worksheet>`,
    ),
    ...extra,
  ])
}

const keys = ['标题', '摘要', '来源', '采集时间', '用途', '来源链接', '文案']
export const shore = [
  '雨后的江岸',
  '转场与环境声',
  '自采手记',
  '2026-11-09T08:30:00+08:00',
  'reference',
  'https://example.invalid/shore',
  '',
]
export const street = [
  '街角的早餐店',
  '开场对白',
  '个人访谈',
  '2026-11-08T15:00:00Z',
  'reference',
  '',
  '一碗热汤，一天的开始。',
]
export const samples = [
  shore,
  street,
  shore,
  ['缺失来源', '远景', '', '2026-11-08T15:00:00Z', 'reference', '', '云海'],
]

export async function sourceFile(format: string, rows = samples) {
  let bytes: Uint8Array
  if (format === 'xlsx') bytes = await workbook([keys, ...rows])
  else if (format === 'json')
    bytes = new TextEncoder().encode(
      JSON.stringify(rows.map((row) => Object.fromEntries(keys.map((k, i) => [k, row[i]])))),
    )
  else bytes = new TextEncoder().encode([keys, ...rows].map((row) => row.join(',')).join('\r\n'))
  return { name: '外景采集.' + format, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) }
}

export async function batchScripts() {
  const root = new URL('../../../.cache/business-api/', import.meta.url)
  return process.env.REF_BATCH_BUNDLE === '1'
    ? new Map(
        readdirSync(root)
          .filter((name) => /\.m?js$/u.test(name))
          .map((name) => ['/' + name, readFileSync(new URL(name, root), 'utf8')]),
      )
    : bundle(['host', 'shared'])
}
