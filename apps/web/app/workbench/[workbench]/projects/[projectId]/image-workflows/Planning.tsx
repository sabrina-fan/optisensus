import { starters } from './image-workflow-starters.ts'
import { useRef, useState } from 'react'
import {
  planSeries,
  requestDesign,
  saveDesign,
  type WorkflowDesign,
} from '../../../../../../lib/image-workflow-client.ts'
import type { DraftRunItem, ImageWorkflowBinding } from '../../../../../../lib/image-workflow-types.ts'
import { defaultDraftItems, newIdempotencyKey } from './image-format.ts'
import type { ImageWorkflowController } from './image-workflow-state.ts'
import styles from './image-workflows.module.css'

type Props = { wf: ImageWorkflowController; binding: ImageWorkflowBinding | null }

function Review({ wf }: { wf: ImageWorkflowController }) {
  const { draftItems: items, busy } = wf.state
  const locked = busy !== null
  function edit(index: number, patch: Partial<DraftRunItem>) {
    wf.review(items.map((item, i) => (i === index ? { ...item, ...patch } : item)))
  }
  function move(index: number) {
    const next = [...items]
    const row = next.splice(index, 1)[0]
    if (row) next.splice(index - 1, 0, row)
    wf.review(next)
  }
  return (
    <div className={styles.composerItems}>
      <strong>审核系列 · {items.length} 张</strong>
      <p className={styles.panelNote}>保留 2 至 8 张，每条单独生成一张。请在提交前核对正文。</p>
      {items.map((item, index) => (
        <div key={index} className={styles.composerItem}>
          <label className={styles.field}>
            <span>第 {index + 1} 张标题</span>
            <input
              value={item.label}
              disabled={locked}
              maxLength={60}
              onChange={(e) => edit(index, { label: e.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span>第 {index + 1} 张提示词</span>
            <textarea
              maxLength={4000}
              disabled={locked}
              value={item.seriesPrompt}
              onChange={(e) => edit(index, { seriesPrompt: e.target.value })}
            />
          </label>
          <div className={styles.toolbar}>
            <button className={styles.smallButton} disabled={locked || !index} onClick={() => move(index)}>
              上移
            </button>
            <button
              className={styles.smallButtonDanger}
              disabled={locked || items.length <= 1}
              onClick={() => wf.review(items.filter((_, i) => index !== i))}
            >
              移除
            </button>
          </div>
        </div>
      ))}
      <ReviewActions wf={wf} />
    </div>
  )
}
function restoreInputs(wf: ImageWorkflowController) {
  const { templateDetail, draftItems } = wf.state
  const rows = defaultDraftItems(templateDetail)
  if (draftItems[0]) rows[0] = { label: '', variables: draftItems[0].variables }
  wf.review(rows)
}

function ReviewActions({ wf }: { wf: ImageWorkflowController }) {
  const { draftItems: items, busy } = wf.state
  const [append, setAppend] = useState('')
  const locked = busy !== null
  const ready =
    items.length >= 2 &&
    items.length <= 8 &&
    items.every((i) => i.seriesPrompt?.trim() && i.seriesPrompt.length <= 4000 && i.label.length <= 60)
  return (
    <div className={styles.formGrid}>
      <label className={styles.field}>
        统一追加要求
        <input disabled={locked} value={append} onChange={(e) => setAppend(e.target.value)} />
      </label>
      <div className={styles.toolbar}>
        <button
          className={styles.smallButton}
          disabled={locked || !append.trim()}
          onClick={() => {
            wf.review(
              items.map((item) => ({
                ...item,
                seriesPrompt: [item.seriesPrompt?.trim(), append.trim()].join('\n').trim(),
              })),
            )
            setAppend('')
          }}
        >
          追加到全部
        </button>
        <button
          className={styles.smallButton}
          disabled={locked || items.length >= 8}
          onClick={() =>
            wf.review([...items, { variables: items[0]?.variables ?? {}, label: '', seriesPrompt: '' }])
          }
        >
          补一张
        </button>
        <button className={styles.smallButton} disabled={locked} onClick={() => restoreInputs(wf)}>
          返回变量设置
        </button>
        <button
          className="os-button os-button--primary"
          data-testid="image-workflow-run-button"
          disabled={locked || !ready}
          onClick={wf.submitRun}
        >
          确认生成 {items.length} 张
        </button>
      </div>
    </div>
  )
}

function Design({ wf, request }: { wf: ImageWorkflowController; request: (input: object) => object }) {
  const [prompt, setPrompt] = useState('')
  const [draft, setDraft] = useState<WorkflowDesign>()
  const locked = wf.state.busy !== null
  return (
    <div className={styles.formGrid}>
      <div className={styles.toolbar}>
        {starters.map((template) => (
          <button
            key={template.name}
            disabled={locked}
            className={styles.smallButton}
            onClick={() => setDraft(template)}
          >
            {template.name}
          </button>
        ))}
      </div>
      <details>
        <summary>工作流助手 · 起草模板</summary>
        <div className={styles.formGrid}>
          <label className={styles.field}>
            工作流需求
            <textarea
              value={prompt}
              maxLength={4000}
              disabled={locked}
              onChange={(e) => setPrompt(e.target.value)}
            />
          </label>
          <button
            className={styles.smallButton}
            disabled={locked || !prompt.trim()}
            onClick={() =>
              void wf.runTask('design', async () => {
                setDraft(await requestDesign(wf.base, request({ prompt })))
              })
            }
          >
            起草模板
          </button>
        </div>
      </details>
      {draft ? <DesignPreview wf={wf} draft={draft} setDraft={setDraft} /> : null}
    </div>
  )
}

export function Planning({ wf, binding }: Props) {
  const { draftItems, busy } = wf.state
  const [profile, setProfile] = useState('')
  const pending = useRef({ key: '', body: '' })
  const locked = busy !== null
  function request(input: object) {
    const profileKey = profile.trim()
    if (!profileKey) throw new Error('请填写文本模型配置键')
    const body = JSON.stringify({ profileKey, ...input })
    if (body !== pending.current.body) pending.current = { body, key: newIdempotencyKey() }
    return { ...input, profileKey, idempotencyKey: pending.current.key }
  }
  const first = draftItems[0]
  if (first?.seriesPrompt !== undefined) return <Review wf={wf} />
  return (
    <div className={styles.composerItem}>
      <label className={styles.field}>
        文本模型配置键
        <input
          placeholder="使用工作台已授权的文本模型"
          disabled={locked}
          value={profile}
          onChange={(e) => setProfile(e.target.value)}
        />
      </label>
      <Design wf={wf} request={request} />
      {binding?.config.kind === 'image' && first ? (
        <SeriesForm
          wf={wf}
          bindingId={binding.bindingId}
          first={first}
          request={request}
          enabled={!!profile.trim()}
          complete={() => {
            pending.current.body = ''
          }}
        />
      ) : null}
    </div>
  )
}

type SeriesFormProps = {
  wf: ImageWorkflowController
  bindingId: string
  first: DraftRunItem
  request: (input: object) => object
  enabled: boolean
  complete: () => void
}

function SeriesForm({ wf, bindingId, first, request, enabled, complete }: SeriesFormProps) {
  const snapshot = wf.state.templateDetail?.snapshot
  const locked = wf.state.busy !== null
  const [count, setCount] = useState(snapshot?.targetCount ?? 4)
  const [instruction, setInstruction] = useState(
    snapshot?.seriesInstruction ??
      '围绕同一主题拆分成封面图、核心信息图、场景图和总结图；每张图需要画面重点不同但视觉风格一致。',
  )
  const [systemPrompt, setSystem] = useState('')
  async function plan() {
    const drafts = await planSeries(
      wf.base,
      request({ bindingId, count, instruction, systemPrompt, variables: first.variables }),
    )
    wf.review(drafts.map((d) => ({ variables: first.variables, seriesPrompt: d.prompt, label: d.title })))
    complete()
  }
  return (
    <>
      <p className={styles.panelNote}>
        按下方第 1 项变量规划系列。规划仅调用文本模型，每批审核后提交 2 至 8 张。
      </p>
      <div className={styles.formGrid}>
        <label className={styles.field}>
          目标张数
          <input
            type="number"
            min={1}
            max={20}
            disabled={locked}
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
          />
        </label>
        <label className={styles.field}>
          系列拆分规则
          <textarea value={instruction} disabled={locked} onChange={(e) => setInstruction(e.target.value)} />
        </label>
        <label className={styles.field}>
          规划系统提示词
          <textarea value={systemPrompt} disabled={locked} onChange={(e) => setSystem(e.target.value)} />
        </label>
      </div>
      <button
        className={styles.smallButton}
        disabled={locked || !enabled}
        onClick={() => void wf.runTask('plan', plan)}
      >
        规划系列
      </button>
    </>
  )
}
const fields = [
  ['promptTemplate', '提示词模板'],
  ['negativePrompt', '负面提示词'],
  ['systemPrompt', '图片系统提示词'],
] as const
function DesignPreview({
  wf,
  draft,
  setDraft,
}: {
  wf: ImageWorkflowController
  draft: WorkflowDesign
  setDraft: (value: WorkflowDesign | undefined) => void
}) {
  const locked = wf.state.busy !== null
  return (
    <>
      <label className={styles.field}>
        名称
        <input
          disabled={locked}
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        />
      </label>
      <p className={styles.panelNote}>
        变量：{draft.snapshot.variables.map((v) => v.key).join('、')}。模型与数量由绑定节点决定。
      </p>
      {fields.map(([key, label]) => (
        <label className={styles.field} key={key}>
          {label}
          <textarea
            disabled={locked}
            rows={key === 'promptTemplate' ? 5 : 2}
            maxLength={4000}
            value={draft.snapshot[key] ?? ''}
            onChange={(e) => setDraft({ ...draft, snapshot: { ...draft.snapshot, [key]: e.target.value } })}
          />
        </label>
      ))}
      <pre className={styles.designPreview}>{JSON.stringify(draft.snapshot, null, 2)}</pre>
      <button
        className={styles.smallButton}
        disabled={locked}
        onClick={() =>
          void wf.runTask('save', async () => {
            const saved = await saveDesign(wf.templatesBase, draft)
            setDraft(undefined)
            await wf.selectSaved(saved.templateId)
          })
        }
      >
        保存为工作台模板
      </button>
    </>
  )
}
