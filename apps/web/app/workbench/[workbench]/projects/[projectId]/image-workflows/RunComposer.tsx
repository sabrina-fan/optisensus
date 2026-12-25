'use client'

import type {
  DraftRunItem,
  ImageWorkflowBinding,
  ImageWorkflowVariable,
} from '../../../../../../lib/image-workflow-types.ts'
import { variablesOf } from './image-format.ts'
import type { ImageWorkflowController } from './image-workflow-state.ts'
import styles from './image-workflows.module.css'

function VariableField({
  wf,
  index,
  item,
  variable,
  locked,
}: {
  wf: ImageWorkflowController
  index: number
  item: DraftRunItem
  variable: ImageWorkflowVariable
  locked: boolean
}) {
  const label = variable.label ?? variable.key
  return (
    <label className={styles.field}>
      <span>
        {label}
        {variable.required ? ' *' : ''}
      </span>
      <input
        type="text"
        data-testid={`image-workflow-item-var-${index}-${variable.key}`}
        value={item.variables[variable.key] ?? ''}
        placeholder={variable.defaultValue ?? label}
        maxLength={500}
        disabled={locked}
        onChange={(event) => {
          wf.setItemVariable(index, variable.key, event.target.value)
        }}
      />
    </label>
  )
}

function ComposerItem({
  wf,
  index,
  item,
  variables,
  locked,
  count,
}: {
  wf: ImageWorkflowController
  index: number
  item: DraftRunItem
  variables: ImageWorkflowVariable[]
  locked: boolean
  count: number
}) {
  return (
    <div className={styles.composerItem} data-testid="image-workflow-run-item-input" data-index={index}>
      <div className={styles.itemHead}>
        <strong>第 {index + 1} 项</strong>
        <button
          type="button"
          className={styles.smallButton}
          data-testid={`image-workflow-remove-item-${index}`}
          disabled={locked || count <= 2}
          onClick={() => {
            wf.removeItem(index)
          }}
        >
          移除
        </button>
      </div>
      <div className={styles.formGrid}>
        <label className={styles.field}>
          <span>项标签</span>
          <input
            type="text"
            data-testid={`image-workflow-item-label-${index}`}
            value={item.label}
            placeholder={`例如：第 ${index + 1} 张`}
            maxLength={60}
            disabled={locked}
            onChange={(event) => {
              wf.setItemLabel(index, event.target.value)
            }}
          />
        </label>
        {variables.map((variable) => (
          <VariableField
            key={variable.key}
            wf={wf}
            index={index}
            item={item}
            variable={variable}
            locked={locked}
          />
        ))}
      </div>
    </div>
  )
}

function BindingSummary({ binding }: { binding: ImageWorkflowBinding }) {
  return (
    <div className={styles.selectionSummary} data-testid="image-workflow-composer-binding">
      <span>
        当前绑定：{binding.templateName} · 模板 v{binding.templateVersion}
      </span>
      <span className={styles.hashLine}>
        快照哈希 <code>{binding.templateSnapshotHash}</code>
      </span>
    </div>
  )
}

function ComposerActions({
  wf,
  canWrite,
  binding,
  count,
}: {
  wf: ImageWorkflowController
  canWrite: boolean
  binding: ImageWorkflowBinding | null
  count: number
}) {
  const busy = wf.state.busy !== null
  const locked = !canWrite || busy
  const canRun = !locked && binding !== null && wf.state.templateDetail !== null && count >= 2
  return (
    <div className={styles.composerActions}>
      <div className={styles.toolbar}>
        <button
          type="button"
          className={styles.smallButton}
          data-testid="image-workflow-add-item"
          disabled={locked || count >= 8 || wf.state.templateDetail === null}
          onClick={wf.addItem}
        >
          新增一项
        </button>
        <button
          type="button"
          className="os-button os-button--primary"
          data-testid="image-workflow-run-button"
          disabled={!canRun}
          onClick={wf.submitRun}
        >
          {wf.state.busy === 'run' ? '提交运行中…' : `批量运行 ${count} 项`}
        </button>
      </div>
      <p className={styles.panelNote}>
        至少 2 项、最多 8 项；幂等键{' '}
        <code data-testid="image-workflow-idempotency-key">{wf.state.idempotencyKey}</code>
      </p>
    </div>
  )
}

export function RunComposer({
  wf,
  canWrite,
  binding,
}: {
  wf: ImageWorkflowController
  canWrite: boolean
  binding: ImageWorkflowBinding | null
}) {
  const locked = !canWrite || wf.state.busy !== null
  const variables = variablesOf(wf.state.templateDetail)
  return (
    <section className={styles.panel} data-testid="image-workflow-composer">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>批量运行 · 至少两项</p>
          <h2>提交图片工作流运行</h2>
          <p className={styles.panelNote}>每一项按冻结的模板快照渲染提示词，并复用模型网关生成与归档版本。</p>
        </div>
      </div>
      {binding ? <BindingSummary binding={binding} /> : null}
      {!binding ? (
        <p className={styles.emptyNote} data-testid="image-workflow-composer-empty">
          尚未选择绑定；请先在上方绑定模板与配置节点。
        </p>
      ) : null}
      {binding && wf.state.templateDetail === null ? (
        <p className={styles.panelNote}>正在加载绑定模板变量…</p>
      ) : null}
      {binding && wf.state.templateDetail !== null ? (
        <>
          <div className={styles.composerItems}>
            {wf.state.draftItems.map((item, index) => (
              <ComposerItem
                key={index}
                wf={wf}
                index={index}
                item={item}
                variables={variables}
                locked={locked}
                count={wf.state.draftItems.length}
              />
            ))}
          </div>
          <ComposerActions wf={wf} canWrite={canWrite} binding={binding} count={wf.state.draftItems.length} />
        </>
      ) : null}
    </section>
  )
}
