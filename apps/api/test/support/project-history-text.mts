import { createHash } from 'node:crypto'
import type { ProjectHistoryStore } from '../../src/project-history-store-types.ts'

function longSubtitle(version: number, length: number) {
  const opening =
    '1\n00:00:00,000 --> 00:00:04,000\n第' +
    version +
    '版 · 城市的清晨\n<script>window.leaked=true</script> & https://example.invalid/\n'
  const tail = '\n第' + version + '版结束。'
  const line = '晨光沿着河面铺开，渡船驶离码头。岸边的花店拉起卷帘门，第一辆电车从街角经过。\n'
  return (
    opening +
    line.repeat(Math.ceil(length / line.length)).slice(0, length - opening.length - tail.length - 1) +
    '🌿' +
    tail
  )
}

export async function seedHistoryText(
  url: string,
  scope: Parameters<ProjectHistoryStore['archiveHistory']>[0]['scope'],
  user: string,
  lengths: number[],
) {
  const { connectProjectHistoryStore } = (await import(
    new URL('../../dist/project-history-store.js', import.meta.url).href
  )) as { connectProjectHistoryStore: (url: string) => Promise<ProjectHistoryStore> }
  const store = await connectProjectHistoryStore(url)
  try {
    const results = []
    for (const [i, length] of lengths.entries()) {
      const subtitleSrt = longSubtitle(i + 1, length)
      const { record } = await store.archiveHistory({
        scope,
        subtitleSrt,
        title: '城市的清晨',
        styleName: '街巷纪实',
        category: '排版成片',
        fileName: 'morning.mp4',
        sourceEditId: 'fixture-edit',
        sourceFlowVersion: i + 1,
        sourceApprovalId: null,
        renderId: 'fixture-render-' + i,
        outputVersionId: 'fixture-version-' + i,
        outputSha256: createHash('sha256').update(subtitleSrt).digest('hex'),
        outputBytes: 1024,
        width: 160,
        height: 90,
        fps: 2,
        frames: 20,
        durationSeconds: 10,
        createdByUserId: user,
        createdAt: new Date().toISOString(),
      })
      results.push({ record, subtitleSrt })
    }
    return results
  } finally {
    await store.disconnect()
  }
}
