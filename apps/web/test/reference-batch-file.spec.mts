import { expect, test } from '@playwright/test'
import { readReferenceFile } from '../lib/reference-batch-file.ts'

const api = { workspaceId: 'w', workbench: 'cy' } as const

test('SH-REF-BATCH CSV 映射中文列，引用换行后按原始行号提示错列', async () => {
  const csv =
    '\uFEFF标题,来源,采集时间,摘要,文案\r\n"春,日",自采,2026-01-02T00:00:00Z,"上""下","一\r\n二"\r\n短行,自采\r\n'
  const rows = await readReferenceFile(new File([csv], '参考.CSV'))
  expect(rows).toEqual([
    {
      line: 2,
      fields: {
        title: '春,日',
        sourceLabel: '自采',
        collectedAt: '2026-01-02T00:00:00Z',
        summary: '上"下',
        text: '一\n二',
      },
    },
    { line: 4, fields: {}, error: expect.stringContaining('列数') },
  ])
})

test('SH-REF-BATCH JSON 数组保留原行，类型错误、重复映射与无效记录不吞掉有效资料', async () => {
  const data = [
    { title: 123 },
    null,
    { 标题: '春', title: '夏' },
    { 标题: '秋', 文案: '秋水', pendingVerification: true },
  ]
  const rows = await readReferenceFile(new File([JSON.stringify(data)], '秋日.json'))
  expect(rows.map((r) => r.line)).toEqual([1, 2, 3, 4])
  expect(rows[0]?.error).toContain('文本')
  expect(rows[1]?.error).toContain('对象')
  expect(rows[2]?.error).toContain('重复')
  expect(rows[3]?.fields).toEqual({ title: '秋', text: '秋水', pendingVerification: 'true' })
})

import { build } from 'vite'
import { fileURLToPath } from 'node:url'
import { part, workbook } from './reference-batch-fixtures.mts'
import type { Page } from '@playwright/test'

async function browserParser(page: Page) {
  const out = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(new URL('../lib/reference-batch-file.ts', import.meta.url)),
        formats: ['es'],
      },
    },
  })
  const entry = (Array.isArray(out) ? out : [out])
    .flatMap((o) => ('output' in o ? o.output : []))
    .find((c) => c.type === 'chunk' && c.isEntry)
  if (entry?.type !== 'chunk') throw new Error('未生成解析器')
  const requests: string[] = []
  await page.route('**/*', (route) => {
    const url = route.request().url()
    if (url === 'http://127.0.0.1/')
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
    if (url === 'http://127.0.0.1/parse.js')
      return route.fulfill({ contentType: 'text/javascript', body: entry.code })
    requests.push(url)
    return route.abort()
  })
  await page.goto('http://127.0.0.1/')
  const read = (bytes: Uint8Array) =>
    page.evaluate(async (base64) => {
      const path = '/parse.js'
      const parser = (await import(path)) as typeof import('../lib/reference-batch-file.ts')
      const file = new File([Uint8Array.from(atob(base64), (v) => v.charCodeAt(0))], '样例.xlsx')
      return parser.readReferenceFile(file)
    }, Buffer.from(bytes).toString('base64'))
  return { read, requests }
}

test('SH-REF-BATCH Excel 读取实际首表、共享字符串和稀疏列，公式逐行拒绝', async ({ page }) => {
  const { read, requests } = await browserParser(page)
  const bytes = await workbook(
    [
      ['标题', '文案', '来源'],
      ['江岸', '', '个人 & 记录'],
    ],
    [],
    '<row r="8"><c r="A8"><f>HYPERLINK("https://example.invalid")</f><v>1</v></c></row>',
  )
  const rows = await read(bytes)
  expect(rows[0]).toEqual({ line: 2, fields: { title: '江岸', sourceLabel: '个人 & 记录' } })
  expect(rows[1]?.line).toBe(8)
  expect(rows[1]?.error).toContain('公式')
  expect(requests).toEqual([])
})

test('SH-REF-BATCH 拒绝任意包路径中的外部关系、超量解压与外部实体', async ({ page }) => {
  const { read, requests } = await browserParser(page)
  const rows = [['标题'], ['正常资料']]
  const link = part(
    'xl/drawings/_rels/drawing1.xml.rels',
    '<Relationships><Relationship Id="ref" TargetMode="External" Target="https://example.invalid"/></Relationships>',
  )
  await expect(read(await workbook(rows, [link]))).rejects.toThrow(/外部关系/)
  await expect(
    read(await workbook(rows, [{ ...part('xl/extra.xml', 'x'), uncompressedSizeOverride: 50_000_000 }])),
  ).rejects.toThrow(/解压/)
  await expect(
    read(
      await workbook(rows, [
        part('_rels/notes.xml.rels', '<!DOCTYPE test SYSTEM "https://example.invalid"><Relationships/>'),
      ]),
    ),
  ).rejects.toThrow(/外部声明/)
  expect(requests).toEqual([])
})

test('SH-REF-BATCH 拒绝重名、超量目录以及伪造解压长度的工作簿', async ({ page }) => {
  const { read, requests } = await browserParser(page)
  const rows = [['标题'], ['原件']]
  await expect(read(await workbook(rows, [part('XL/WORKBOOK.xml', 'x')]))).rejects.toThrow(/重复路径/)
  const entries = Array.from({ length: 251 }, (_, i) => part('s' + i, ''))
  await expect(read(await workbook(rows, entries))).rejects.toThrow(/数量/)
  const mismatch = { ...part('xl/other.xml', 'x'.repeat(1000)), uncompressedSizeOverride: 1 }
  await expect(read(await workbook(rows, [mismatch]))).rejects.toThrow(/工作簿/)
  expect(requests).toEqual([])
})

import { previewReferences } from '../lib/reference-batch-preview.ts'

test('SH-REF-BATCH 预览复用登记规则，跨格式同一资料使用相同的私有写入身份', async () => {
  const csv =
    '标题,摘要,来源,采集时间,来源链接\n海岸,浪花,自采,2026-01-02T00:00:00Z,https://example.invalid/a'
  const item = {
    title: '海岸',
    summary: '浪花',
    sourceLabel: '自采',
    collectedAt: '2026-01-02T00:00:00Z',
    sourceUrl: 'https://example.invalid/a',
  }
  const json = JSON.stringify([
    item,
    { ...item, title: ' 海岸 ', collectedAt: '2026-01-02T08:00:00+08:00' },
    { ...item, summary: '' },
    { ...item, pendingVerification: false },
    { ...item, scope: 'summary' },
  ])
  const fileRows = await readReferenceFile(new File([csv], '海岸.csv'))
  const rows = previewReferences(await readReferenceFile(new File([json], '海岸.json')), api)
  expect(rows[0]?.input).toMatchObject({
    ...item,
    scope: 'private',
    usage: 'reference',
    pendingVerification: true,
  })
  expect(rows[0]?.input).toEqual(previewReferences(fileRows, api)[0]?.input)
  expect(rows[1]?.error).toContain('第 1 行')
  expect(rows[2]?.error).toContain('摘要')
  expect(rows[3]?.error).toContain('待核实')
  expect(rows[4]?.error).toContain('私有')
})

import { importReferences } from '../lib/reference-batch.ts'

test('SH-REF-BATCH 收到失败回执只重试失败行，保持请求身份，撤权后停止', async () => {
  const make = (title: string, line: number) => ({
    line,
    fields: {
      title,
      summary: '场景',
      sourceLabel: '自采',
      collectedAt: '2026-01-02T00:00:00Z',
      text: '春风',
    },
  })
  const rows = previewReferences([make('甲', 1), make('乙', 2), make('乙', 3)], api)
  const calls: string[] = []
  const controller = new AbortController()
  const save = async (input: { requestId: string }) => {
    calls.push(input.requestId)
    if (calls.length === 2) return { ok: false as const, message: '暂不可用' }
    return { ok: true as const, data: { id: 'cat_' + calls.length } }
  }
  const first = await importReferences(rows, save, controller.signal)
  expect(first[0]?.savedId).toBe('cat_1')
  expect(first[1]?.error).toBe('暂不可用')
  const retry = await importReferences(first, save, controller.signal)
  expect(calls).toHaveLength(3)
  expect(calls[2]).toBe(calls[1])
  expect(retry[1]?.savedId).toBe('cat_3')
  expect(retry[2]?.error).toContain('重复')
  await importReferences(
    rows,
    async (input) => {
      controller.abort()
      return save(input)
    },
    controller.signal,
  )
  expect(calls).toHaveLength(4)
})

test('SH-REF-BATCH 区分单条页的使用范围与用途，不接受行内公开指令', async () => {
  const csv =
    '标题,分析摘要,来源名称,采集时间,原始文案,使用范围,用途\n清晨,灯光,自采,2026-01-02T00:00:00Z,你好,仅自己可见,analysis\n午后,光影,自采,2026-01-02T00:00:00Z,日光,summary,reference'
  const rows = previewReferences(await readReferenceFile(new File([csv], '资料.csv')), api)
  expect(rows[0]?.input).toMatchObject({
    title: '清晨',
    summary: '灯光',
    sourceLabel: '自采',
    text: '你好',
    scope: 'private',
    usage: 'analysis',
  })
  expect(rows[1]?.error).toContain('私有')
})

test('SH-REF-BATCH 文件限制及行数上限，拒绝超限和不可解码输入', async () => {
  const read = (text: string, name = '记录.csv') => readReferenceFile(new File([text], name))
  const csv = '标题\n' + '例子\n'.repeat(500)
  expect(await read(csv)).toHaveLength(500)
  await expect(read(csv + '越界')).rejects.toThrow(/500/)
  await expect(read(JSON.stringify(Array<string>(501).fill('行')), '记录.json')).rejects.toThrow(/500/)
  await expect(read('x'.repeat(5000001))).rejects.toThrow(/5 MB/)
  await expect(read('a,'.repeat(65))).rejects.toThrow(/64/)
  await expect(readReferenceFile(new File([new Uint8Array([255])], '记录.csv'))).rejects.toThrow(/UTF-8/)
})

test('SH-REF-BATCH 相同行换空间或工作台不复用其他归属的写入编号', async () => {
  const rows = await readReferenceFile(
    new File(['标题,摘要,来源,采集时间,文案\n甲,远景,自采,2026-11-08T15:00:00Z,山'], 'a.csv'),
  )
  const ids = [
    { workspaceId: 'a', workbench: 'cy' },
    { workspaceId: 'b', workbench: 'cy' },
    { workspaceId: 'a', workbench: 'ic' },
  ] as const
  expect(new Set(ids.map((api) => previewReferences(rows, api)[0]?.input?.requestId)).size).toBe(3)
})
