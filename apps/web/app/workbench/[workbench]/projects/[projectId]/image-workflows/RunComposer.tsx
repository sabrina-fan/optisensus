'use client'

import type {
  DraftRunItem,
  ImageWorkflowBinding,
  ImageWorkflowVariable,
} from '../../../../../../lib/image-workflow-types.ts'
import { Planning } from './Planning.tsx'
import { variablesOf } from './image-format.ts'
import type { ImageWorkflowController } from './image-workflow-state.ts'
import { FinalPrompts } from './FinalPrompts.tsx'
import styles from './image-workflows.module.css'

function optionsFor(variable: ImageWorkflowVariable) {
  return variable.type === 'boolean' ? ['false', 'true'] : variable.options
}
function optionText(type: string | undefined, value: string) {
  if (type !== 'boolean') return value
  return value === 'true' ? '开启' : '关闭'
}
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
  const props = {
    'data-testid': `image-workflow-item-var-${index}-${variable.key}`,
    disabled: locked,
    value: item.variables[variable.key] ?? '',
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
      wf.setItemVariable(index, variable.key, event.target.value)
    },
  }
  const options = optionsFor(variable)
  return (
    <label className={styles.field}>
      <span>
        {label}
        {variable.required !== false ? ' *' : ''}
      </span>
      {['boolean', 'select'].includes(variable.type ?? 'text') ? (
        <select {...props}>
          {variable.type === 'select' ? <option value="">请选择</option> : null}
          {options?.map((value) => (
            <option key={value} value={value}>
              {optionText(variable.type, value)}
            </option>
          ))}
        </select>
      ) : variable.type === 'textarea' ? (
        <textarea {...props} maxLength={500} />
      ) : (
        <input
          {...props}
          type={variable.type === 'number' ? 'number' : 'text'}
          placeholder={variable.defaultValue}
          maxLength={500}
        />
      )}
    </label>
  )
}

function ComposerItem({
  wf,
  index,
  item,
  variables,
  locked,
  canRemove,
}: {
  wf: ImageWorkflowController
  index: number
  item: DraftRunItem
  variables: ImageWorkflowVariable[]
  locked: boolean
  canRemove: boolean
}) {
  return (
    <div className={styles.composerItem} data-testid="image-workflow-run-item-input" data-index={index}>
      <div className={styles.itemHead}>
        <strong>第 {index + 1} 项</strong>
        <button
          type="button"
          className={styles.smallButton}
          data-testid={`image-workflow-remove-item-${index}`}
          disabled={locked || !canRemove}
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

function runLabel(count: number, binding: ImageWorkflowBinding) {
  return count === 1 ? '生成 ' + (binding.config.count ?? 1) + ' 张' : `批量运行 ${count} 项`
}

function ComposerActions({
  wf,
  canWrite,
  binding,
  count,
}: {
  wf: ImageWorkflowController
  canWrite: boolean
  binding: ImageWorkflowBinding
  count: number
}) {
  if (!wf.state.templateDetail || wf.state.templateDetail.snapshot.targetCount !== undefined) return null
  const busy = wf.state.busy !== null
  const locked = !canWrite || busy
  const image = binding.config.kind === 'image'
  const minimum = image ? 1 : 2
  const canRun = !locked && count >= minimum
  const label = runLabel(count, binding)
  return (
    <div className={styles.composerActions}>
      <div className={styles.toolbar}>
        <button
          type="button"
          className={styles.smallButton}
          data-testid="image-workflow-add-item"
          disabled={locked || count >= 8}
          onClick={wf.addItem}
        >
          新增一项
        </button>
        <button
          type="button"
          className="os-button os-button--primary"
          data-testid="image-workflow-run-button"
          disabled={!canRun || wf.checking}
          onClick={wf.submitRun}
        >
          {wf.state.busy === 'run' ? '提交运行中…' : label}
        </button>
      </div>
      <p className={styles.panelNote}>
        {minimum} 至 8 项 · 幂等键{' '}
        <code data-testid="image-workflow-idempotency-key">{wf.state.idempotencyKey}</code>
      </p>
    </div>
  )
}

function visibleItems(wf: ImageWorkflowController) {
  const { templateDetail, draftItems } = wf.state
  return templateDetail?.snapshot.targetCount === undefined ? draftItems : draftItems.slice(0, 1)
}

function ordinary(wf: ImageWorkflowController) {
  return wf.state.templateDetail !== null && wf.state.draftItems[0]?.seriesPrompt === undefined
}
function ReplayPanel({ wf }: { wf: ImageWorkflowController }) {
  return (
    <section className={styles.panel} data-testid="image-workflow-composer">
      <strong>运行回执未确认</strong>
      <FinalPrompts wf={wf} />
      <p className={styles.panelNote}>将按原请求重试，保留提交时的提示词和幂等键。</p>
      <button
        type="button"
        className="os-button os-button--primary"
        onClick={() => wf.replay()}
        disabled={wf.state.busy !== null}
      >
        重试原请求
      </button>
    </section>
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
  if (wf.state.retry) return <ReplayPanel wf={wf} />
  const locked = !canWrite || wf.state.busy !== null
  const variables = variablesOf(wf.state.templateDetail)
  const items = visibleItems(wf)
  return (
    <section className={styles.panel} data-testid="image-workflow-composer">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>图片工作流 · 系列可先预览</p>
          <h2>提交图片工作流运行</h2>
          <p className={styles.panelNote}>每一项按冻结的模板快照渲染提示词，并复用模型网关生成与归档版本。</p>
        </div>
      </div>
      {canWrite ? <Planning key={wf.state.selectedBindingId} wf={wf} binding={binding} /> : null}
      {binding ? <BindingSummary binding={binding} /> : null}
      {!binding ? (
        <p className={styles.emptyNote} data-testid="image-workflow-composer-empty">
          尚未选择绑定；请先在上方绑定模板与配置节点。
        </p>
      ) : null}
      {binding && wf.state.templateDetail === null ? (
        <p className={styles.panelNote}>正在加载绑定模板变量…</p>
      ) : null}
      {binding && ordinary(wf) ? (
        <>
          <div className={styles.composerItems}>
            {items.map((item, index) => (
              <ComposerItem
                key={index}
                wf={wf}
                index={index}
                item={item}
                variables={variables}
                locked={locked}
                canRemove={items.length > (binding.config.kind === 'image' ? 1 : 2)}
              />
            ))}
          </div>
          <FinalPrompts wf={wf} />
          <ComposerActions wf={wf} canWrite={canWrite} binding={binding} count={wf.state.draftItems.length} />
        </>
      ) : null}
    </section>
  )
}
