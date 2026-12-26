import assert from 'node:assert/strict'
import { test } from 'node:test'
import { draftPlanOf } from '../lib/manuscript-model.ts'
import { parseManuscriptFile } from '../lib/manuscript-parse.ts'
import type { ManuscriptAssetOption } from '../lib/manuscript-types.ts'
import { docxBytes } from './support/manuscript-zip-fixture.mts'

const PAGE_AND_FLOW = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:r><w:t>第一页今天去公园。</w:t></w:r><w:r><w:br w:type="page"/></w:r><w:r><w:t>第二页看到一只猫。</w:t></w:r></w:p>
<w:p><w:r><w:t>今天去</w:t></w:r><w:r><w:lastRenderedPageBreak/></w:r><w:r><w:t>公园，看到一只猫。</w:t></w:r></w:p>
</w:body></w:document>`

function asset(assetId: string): ManuscriptAssetOption {
  return {
    assetId,
    versionId: `${assetId}_v`,
    name: assetId,
    kind: 'image',
    contentType: 'image/png',
    fileName: `${assetId}.png`,
  }
}

test('DOCX 显式分页断开段落，自动换页的同一句保持一段', async () => {
  const bytes = await docxBytes(PAGE_AND_FLOW)
  const result = await parseManuscriptFile(bytes, '跨页文案.docx')
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.source.text, '第一页今天去公园。\n第二页看到一只猫。\n今天去公园，看到一只猫。')
  assert.deepEqual(result.source.paragraphs, [
    '第一页今天去公园。',
    '第二页看到一只猫。',
    '今天去公园，看到一只猫。',
  ])
})

test('预览里片尾前的前一张插图停在自己的结束帧', () => {
  const assets = [asset('ast_bars'), asset('ast_cat')]
  const plan = draftPlanOf(
    { fps: 30, frameCount: 150 },
    [
      {
        key: 'a',
        assetId: 'ast_bars',
        versionId: 'ast_bars_v',
        atSeconds: '4',
        durationSeconds: '0.4',
        label: '前一张',
      },
      {
        key: 'b',
        assetId: 'ast_cat',
        versionId: 'ast_cat_v',
        atSeconds: '4.7',
        durationSeconds: '0.2',
        label: '后一张',
      },
    ],
    assets,
  )
  assert.equal(plan.error, null)
  assert.deepEqual(
    plan.segments.map((segment) => [segment.kind, segment.fromFrame, segment.toFrame]),
    [
      ['source', 0, 120],
      ['insertion', 120, 132],
      ['source', 132, 141],
      ['insertion', 141, 150],
    ],
  )
})
