'use client'

import { fetchAdminExtensions } from '../../../lib/admin-console-client.ts'
import { extensionLabel, type AdminExtensionView } from '../../../lib/admin-console-model.ts'
import {
  listPromptCategories,
  listPromptEntries,
  type PromptCategoryView,
  type PromptEntryView,
} from '../../../lib/prompt-library-client.ts'
import styles from '../settings/models/ModelSettingsPanel.module.css'
import { AdminSectionHeader } from './AdminShared.tsx'
import { useAdminData } from './use-admin-data.ts'

type SkillsData = {
  categories: PromptCategoryView[]
  prompts: PromptEntryView[]
  extensions: AdminExtensionView[]
}

const EMPTY_SKILLS: SkillsData = { categories: [], prompts: [], extensions: [] }

async function loadSkills(workspaceId: string, workbench: string): Promise<SkillsData> {
  const extensionsPromise = fetchAdminExtensions(workspaceId, workbench)
  if (workbench !== 'ic') {
    return { categories: [], prompts: [], extensions: await extensionsPromise }
  }
  const [categories, listed, extensions] = await Promise.all([
    listPromptCategories(workspaceId),
    listPromptEntries(workspaceId, { pageSize: 50 }),
    extensionsPromise,
  ])
  return { categories, prompts: listed.items, extensions }
}

function PromptsBlock({
  categories,
  prompts,
}: {
  categories: readonly PromptCategoryView[]
  prompts: readonly PromptEntryView[]
}) {
  return (
    <>
      <p className={styles.metaText} data-testid="admin-prompt-categories">
        提示词分类：
        {categories.length === 0 ? '暂无' : categories.map((category) => category.name).join('、')}
      </p>
      {prompts.length === 0 ? (
        <p className={styles.metaText} data-testid="admin-prompt-empty">
          暂无提示词条目。
        </p>
      ) : (
        <div className={styles.tableWrap} role="region" aria-label="提示词表格" tabIndex={0}>
          <table className={styles.table} data-testid="admin-prompts-table">
            <thead>
              <tr>
                <th>标题</th>
                <th>分类</th>
                <th>标签</th>
                <th>版本</th>
                <th>来源</th>
              </tr>
            </thead>
            <tbody>
              {prompts.map((prompt) => (
                <tr key={prompt.id} data-testid="admin-prompt-row" data-prompt-id={prompt.id}>
                  <td>{prompt.title}</td>
                  <td>
                    <code className={styles.code}>{prompt.categoryCode}</code>
                  </td>
                  <td>{prompt.tags.length === 0 ? '—' : prompt.tags.join('、')}</td>
                  <td>{prompt.version}</td>
                  <td>{prompt.sourceKind === 'local' ? '本地' : '外部'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

function ExtensionsTable({ extensions }: { extensions: readonly AdminExtensionView[] }) {
  if (extensions.length === 0) {
    return (
      <p className={styles.metaText} data-testid="admin-extension-empty">
        当前工作台暂无已注册扩展。
      </p>
    )
  }
  return (
    <div className={styles.tableWrap} role="region" aria-label="扩展表格" tabIndex={0}>
      <table className={styles.table} data-testid="admin-extensions-table">
        <thead>
          <tr>
            <th>扩展</th>
            <th>标题</th>
            <th>功能编号</th>
            <th>资源类</th>
            <th>适用工作台</th>
          </tr>
        </thead>
        <tbody>
          {extensions.map((extension) => (
            <tr
              key={extensionLabel(extension)}
              data-testid="admin-extension-row"
              data-kind={extension.kind}
              data-name={extension.name}
              data-version={extension.version}
            >
              <td>
                <code className={styles.code}>{extensionLabel(extension)}</code>
              </td>
              <td>{extension.title}</td>
              <td>{extension.featureId}</td>
              <td>{extension.resourceClass}</td>
              <td>{extension.workbenches.join('、')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function SkillsHeader({ data }: { data: SkillsData }) {
  return (
    <AdminSectionHeader
      title="技能与提示词"
      description="复用提示词库与扩展注册表，展示提示词条目与当前工作台可用扩展。"
      badge={
        <span className={styles.countBadge} data-testid="admin-skills-count">
          {data.prompts.length} 提示词 · {data.extensions.length} 扩展
        </span>
      }
    />
  )
}

export function AdminSkillsSection({
  workspaceId,
  workbench,
  refreshToken,
}: {
  workspaceId: string
  workbench: string | undefined
  refreshToken: number
}) {
  const state = useAdminData(
    () => (workbench ? loadSkills(workspaceId, workbench) : Promise.resolve(EMPTY_SKILLS)),
    [workspaceId, workbench, refreshToken],
  )
  if (!workbench) {
    return (
      <section className={styles.section} data-testid="admin-skills-section">
        <SkillsHeader data={EMPTY_SKILLS} />
        <p className={styles.hint} data-testid="admin-skills-skip">
          当前工作空间尚未开通工作台，无法查看技能与扩展。
        </p>
      </section>
    )
  }
  return (
    <section className={styles.section} data-testid="admin-skills-section">
      <SkillsHeader data={state.data ?? EMPTY_SKILLS} />
      {state.loading && !state.data ? (
        <p className={styles.metaText} data-testid="admin-skills-loading">
          正在加载技能与扩展…
        </p>
      ) : null}
      {state.error ? (
        <p className={styles.noticeError} data-testid="admin-skills-error" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.data ? (
        <>
          {workbench === 'ic' ? (
            <PromptsBlock categories={state.data.categories} prompts={state.data.prompts} />
          ) : (
            <p className={styles.hint} data-testid="admin-prompt-skip">
              提示词库仅适用于 IC 工作台。
            </p>
          )}
          <ExtensionsTable extensions={state.data.extensions} />
        </>
      ) : null}
    </section>
  )
}
