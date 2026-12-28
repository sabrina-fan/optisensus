import { forOpening } from './access-records.ts'
import { cuePool } from './book-studio-cues.ts'
import { bundleSource } from './templates/version-storage.ts'
import { TemplateError } from './templates/errors.ts'
import { createHash } from 'node:crypto'
import type { BookStudioRuntime, ServiceScope } from './book-studio-runtime.ts'
import { bundleBookStyle } from './gallery/book-bundle.ts'
import { listCreationStyles } from './books/creation-styles.ts'
import { canWriteRole } from './access-policy.ts'
import { BookError } from './books/errors.ts'
import type { CreationPlan, CreationStyle } from './books/creation-types.ts'
import type { BookLayoutName } from './books/creation-layouts.ts'
import { authorizationActive, entryStyleBindable } from './gallery/domain.ts'
import { snapshotForVersion } from './gallery/presentations.ts'
import type { StyleSnapshot, StyleTemplateSnapshot } from './gallery/types.ts'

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

function localId(key: string) {
  return 'CY-' + createHash('sha256').update(key).digest('hex').slice(0, 24)
}

function adaptation(style: StyleSnapshot, id: string): CreationStyle {
  const { name, library, family } = style
  const match = [name, family, style.note]
    .map((value) => families.find(([pattern]) => pattern.test(value)))
    .find(Boolean)
  const layoutName = match?.[1] ?? '极简留白'
  const layout = match?.[2] ?? 0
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

function independentStyle(snapshot: StyleTemplateSnapshot, now: Date) {
  const { style, authorization } = snapshot
  // 图鉴与随包另存的快照只能从当前仍可用的来源进入目录。
  if (style.entryId !== null || style.kind !== 'style') return false
  return authorizationActive(authorization, now)
}

async function localStyles(runtime: BookStudioRuntime, context: ServiceScope, now: Date) {
  const { workspaceId, workbench, ownerNamespace } = context
  const scope = { workspaceId, workbench, ownerNamespace }
  const styles: CreationStyle[] = []
  const gallery = await runtime.gallery.store()
  for (const entry of await gallery.listEntries(scope)) {
    if (entry.kind !== 'style' || !entryStyleBindable(entry, now)) continue
    styles.push(adaptation({ ...entry, entryId: entry.entryKey }, localId('entry:' + entry.entryKey)))
  }
  const store = await runtime.templates.store()
  const query = { scope, kind: 'editing-style' as const }
  const seen = new Set<string>()
  for (const summary of await store.list({ ...query, includeRetired: false })) {
    const version = await store
      .read({
        ...query,
        templateId: summary.templateId,
        version: summary.latestVersion,
        purpose: 'new-run',
      })
      .catch((error: unknown) => {
        if (error instanceof TemplateError && error.code === 'TEMPLATE_UNAUTHORIZED') return null
        throw error
      })
    if (!version || version[bundleSource]) continue
    const snapshot = snapshotForVersion(version)
    if (!snapshot || !independentStyle(snapshot, now)) continue
    if (seen.has(version.snapshotHash)) continue
    seen.add(version.snapshotHash)
    styles.push(adaptation(snapshot.style, localId('snapshot:' + version.snapshotHash)))
  }
  return styles
}

async function publishedStyles(runtime: BookStudioRuntime, context: ServiceScope, sourceKey?: string) {
  const rows = await runtime.bundles.sharedCyStyles(context, sourceKey)
  const now = new Date()
  const published = new Map<string, CreationStyle>()
  for (const row of rows) {
    const style = bundleBookStyle(row, now)
    if (style) published.set(row.sourceKey, adaptation(style, row.sourceKey))
  }
  return { published: [...published.values()], effectCount: cuePool(rows, now).length }
}

export async function creationCatalogStyles(runtime: BookStudioRuntime, context: ServiceScope) {
  const [{ published, effectCount }, local] = await Promise.all([
    publishedStyles(runtime, context),
    localStyles(runtime, context, new Date()),
  ])
  const defaults = listCreationStyles()
  const styles = [...defaults, ...published, ...local]
  // 有正式图鉴时，兼容风格和工作空间自建项仍可指定，不能改变原库抽样范围。
  const automatic = published.length
    ? [...published, ...defaults.filter((style) => style.id.startsWith('BOOK-'))]
    : styles
  return { styles, automatic, effectCount }
}

async function requireWriteAccess(runtime: BookStudioRuntime, scope: ServiceScope) {
  const access = await runtime.access.store()
  const [raw, entitlement] = await Promise.all([
    access.membershipFor(scope.workspaceId, scope.userId),
    access.entitlementFor(scope.workspaceId, scope.workbench),
  ])
  const member = forOpening(raw, entitlement)
  if (!member || !canWriteRole(member.role) || entitlement?.ownerNamespace !== scope.ownerNamespace) {
    throw new BookError('BOOK_WORKBENCH_FORBIDDEN', '无权在此工作台创作。')
  }
}

// 批次可能在排队或重试期间失去权限。只核验已选来源，不重新抽样。
export async function requirePlannedStyle(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
  plan: CreationPlan,
) {
  // STY 兼容与 BOOK 原生编号由系统保留，历史批次不依赖当前内置目录。
  if (plan.mode === 'follow' || /^(?:STY|BOOK)-/u.test(plan.styleId)) return
  await requireWriteAccess(runtime, scope)
  const candidates = plan.styleId.startsWith('CY-')
    ? await localStyles(runtime, scope, new Date())
    : (await publishedStyles(runtime, scope, plan.styleId)).published
  const style = candidates.find((s) => s.id === plan.styleId)
  if (
    !style ||
    style.name !== plan.styleName ||
    style.layoutName !== plan.layoutName ||
    style.layout !== plan.layout
  ) {
    throw new BookError('BOOK_CREATION_STYLE_INVALID', '已选风格已变更或不可用，请重新选择。')
  }
}
