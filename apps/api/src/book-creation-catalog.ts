import { createHash } from 'node:crypto'
import type { BookStudioRuntime, ServiceScope } from './book-studio-runtime.ts'
import { listCreationStyles } from './books/creation-styles.ts'
import type { CreationStyle } from './books/creation-types.ts'
import type { BookLayoutName } from './books/creation-layouts.ts'
import { authorizationActive, entryStyleBindable } from './gallery/domain.ts'
import { snapshotForVersion } from './gallery/presentations.ts'
import type { StyleSnapshot } from './gallery/types.ts'

const families: readonly [RegExp, BookLayoutName, 0 | 1 | 2][] = [
  [/账单|小票|财经|财务/u, '成本小票', 0],
  [/摄影|取景|拍立得/u, '摄影取景器', 1],
  [/对话|问答|气泡/u, '问答气泡', 2],
  [/漫画|卡通|波普/u, '漫画分镜', 2],
  [/网格|几何|瑞士/u, '瑞士网格', 2],
  [/剪报|拼贴/u, '拼贴剪报', 0],
  [/代码|终端|控制台|程序/u, '终端指令', 1],
  [/蓝图|机械|工程|制图/u, '蓝图制图', 1],
  [/手写|手账|书页|笔记/u, '手写批注', 0],
  [/档案|索引|文献/u, '档案索引', 0],
  [/黑板|粉笔|课堂/u, '黑板粉笔', 1],
  [/快讯|新闻|日报/u, '快讯播报', 2],
  [/路线|时间轴|地图|流程/u, '路线导览', 2],
  [/电影|胶片|胶卷/u, '电影胶片', 1],
  [/大字|动感|粗体/u, '动感大字', 1],
  [/杂志|封面|海报/u, '杂志封面', 0],
  [/便签|便利贴|插画/u, '缤纷便签', 2],
  [/双栏|对比|对照/u, '双栏对照', 2],
  [/霓虹|灯牌/u, '霓虹灯牌', 1],
]

function adaptation(style: StyleSnapshot, key: string): CreationStyle {
  const { name, library, family } = style
  const match = [name, family, style.note]
    .map((value) => families.find(([pattern]) => pattern.test(value)))
    .find(Boolean)
  const layoutName = match?.[1] ?? '极简留白'
  const layout = match?.[2] ?? 0
  const id = 'CY-' + createHash('sha256').update(key).digest('hex').slice(0, 24)
  return {
    id,
    name,
    library,
    layoutName,
    layout,
    tags: [family, layoutName].filter(Boolean),
    summary: `${library} · ${family} · ${layoutName}`,
  }
}

export async function creationCatalogStyles(runtime: BookStudioRuntime, context: ServiceScope) {
  const { workspaceId, workbench, ownerNamespace } = context
  const scope = { workspaceId, workbench, ownerNamespace }
  const styles = listCreationStyles()
  const now = new Date()
  const gallery = await runtime.gallery.store()
  for (const entry of await gallery.listEntries(scope)) {
    if (entry.kind !== 'style' || !entryStyleBindable(entry, now)) continue
    styles.push(adaptation({ ...entry, entryId: entry.entryKey }, 'entry:' + entry.entryKey))
  }
  const store = await runtime.templates.store()
  const query = { scope, kind: 'editing-style' as const }
  const seen = new Set<string>()
  for (const summary of await store.list({ ...query, includeRetired: false })) {
    const version = await store.read({
      ...query,
      templateId: summary.templateId,
      version: summary.latestVersion,
      purpose: 'new-run',
    })
    const snapshot = snapshotForVersion(version)
    // 关联图鉴条目仅从上面的当前授权记录进入，避免通过旧模板复活失效条目。
    if (
      !snapshot ||
      snapshot.style.entryId !== null ||
      snapshot.style.kind !== 'style' ||
      !authorizationActive(snapshot.authorization, now)
    )
      continue
    if (seen.has(version.snapshotHash)) continue
    seen.add(version.snapshotHash)
    styles.push(adaptation(snapshot.style, 'snapshot:' + version.snapshotHash))
  }
  return styles
}
