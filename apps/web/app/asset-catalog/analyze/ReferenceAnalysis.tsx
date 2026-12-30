'use client'
import { useEffect, useState, useRef, type FormEvent } from 'react'
import { readReference } from '../../../lib/reference-entry-client.ts'
import { fetchModelCapabilities, modelSettingsBase } from '../../../lib/model-settings-client.ts'
import { createDraft } from '../../../lib/draft-client.ts'
import type { ProjectSummary } from '../../../lib/workbench-model.ts'
import type { CatalogScope } from '../../../lib/asset-catalog-types.ts'
import {
  analyzeReference,
  advice,
  prepareSelection,
  notice,
  makeOrder,
  remember,
  forget,
  draftArgs,
  historyLink,
  goals,
  type Selection,
  type Receipt,
  type Order,
} from '../../../lib/reference-analysis-client.ts'

type Props = { scope: CatalogScope; projects: ProjectSummary[]; id: string; initial: string | undefined }
async function selectionFor(scope: CatalogScope, id: string, signal: AbortSignal) {
  const record = await readReference(scope, id, signal)
  if (!record.ok) return record
  if (signal.aborted) return
  const profiles = await fetchModelCapabilities(
    modelSettingsBase(scope.workspaceId, scope.workbench),
    'text.generate',
  ).catch(() => [])
  return prepareSelection(record, profiles)
}
function useAnalysis({ scope, id }: Props) {
  const [selection, setSelection] = useState<Selection>()
  const [receipt, setReceipt] = useState<Receipt>()
  const [message, setMessage] = useState('正在核对资料与模型…')
  const [revision, reload] = useState(0)
  const [draft, setDraft] = useState<string>()
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const active = useRef<AbortController | null>(null)
  const { workspaceId, workbench } = scope
  useEffect(() => {
    const controller = new AbortController()
    active.current = controller
    void selectionFor({ workspaceId, workbench }, id, controller.signal).then((result) => {
      if (!result || controller.signal.aborted) return
      if (!result.ok) return setMessage(result.message)
      setSelection(result.data)
      setReceipt(result.data.receipt)
      setMessage(result.data.receipt ? '已保留原单，可查询结果。' : '')
    })
    return () => controller.abort()
  }, [revision, id, workspaceId, workbench])
  function reset() {
    if (!selection) {
      reload((n) => n + 1)
      return
    }
    forget(id)
    setReceipt(undefined)
    setDraft(undefined)
    setSaved(false)
    setMessage('')
    if (!selection?.profiles.length) reload((n) => n + 1)
  }
  async function run(order: Order | Receipt) {
    const signal = active.current?.signal
    if (!signal || signal.aborted || busy) return
    if ('content' in order) setReceipt(remember(id, order))
    setBusy(true)
    setMessage('正在核对订单…')
    const result = await analyzeReference(scope, id, order, signal)
    if (signal.aborted) return
    setBusy(false)
    setMessage(notice(result))
    if (result.ok && result.data.suggestion) setDraft(advice(result.data))
  }
  async function save() {
    if (!draft || !receipt || !selection || busy || saved) return
    setBusy(true)
    const result = await createDraft(...draftArgs(scope, receipt.projectId, selection.reference.title, draft))
    if (active.current?.signal.aborted) return
    setBusy(false)
    setSaved(result.ok)
    setMessage(result.ok ? '已保存到项目草稿' : result.message)
  }
  return { selection, receipt, busy, message, draft, saved, run, save, reset, setDraft }
}
type State = ReturnType<typeof useAnalysis>

function Brief({ props, selection, run }: { props: Props; selection: Selection; run: State['run'] }) {
  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const order = makeOrder(selection, new FormData(event.currentTarget))
    if (order.content) void run(order)
  }
  return (
    <form onSubmit={start}>
      <div className="pair">
        <label>
          目标项目
          <select name="project" required defaultValue={props.initial}>
            {props.projects.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          建议类型
          <select name="goal">
            {Object.entries(goals).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label>
        我的内容
        <textarea
          name="content"
          required
          rows={4}
          maxLength={4000}
          placeholder="描述作品、受众和想突出的细节"
        />
      </label>
      <label>
        分析模型
        <select name="profile" required>
          {selection.profiles.map((p) => (
            <option key={p.profileKey} value={p.profileKey}>
              {p.displayName}
            </option>
          ))}
        </select>
      </label>
      <label>
        <input type="checkbox" name="confirmFee" required /> 确认发送所选资料和我的内容，按模型实际用量计费
      </label>
      <button className="primary">开始分析</button>
    </form>
  )
}
function Result({ state, props, receipt }: { state: State; props: Props; receipt: Receipt }) {
  const { busy, draft, saved } = state
  const project = props.projects.find((p) => p.id === receipt.projectId)
  return (
    <>
      <p>
        {project?.name ?? '项目不可用'} · {goals[receipt.goal as keyof typeof goals]}
      </p>
      {draft === undefined && (
        <button disabled={busy} onClick={() => void state.run(receipt)}>
          查原单
        </button>
      )}
      <button disabled={busy} onClick={state.reset}>
        新建分析
      </button>
      {draft !== undefined && (
        <>
          <label>
            创作建议稿
            <textarea
              rows={10}
              value={draft}
              readOnly={busy || saved}
              onChange={(e) => state.setDraft(e.target.value)}
            />
          </label>
          {saved ? (
            <a href={historyLink(props.scope, receipt.projectId)}>继续编辑</a>
          ) : (
            <button
              className="primary"
              disabled={busy || !project || !draft.trim()}
              onClick={() => void state.save()}
            >
              保存到项目草稿
            </button>
          )}
        </>
      )}
    </>
  )
}
export function ReferenceAnalysis(props: Props) {
  const state = useAnalysis(props)
  const { selection, receipt, message } = state
  const ref = selection?.reference
  return (
    <main className="analysis">
      <header>素材中心　/　对标资料</header>
      <h1>对标分析</h1>
      <div role="status">{message}</div>
      {selection && ref ? (
        <section>
          <aside>
            <strong>待核实</strong>
            <h2>{ref.title}</h2>
            <small>
              {ref.sourceLabel} · {ref.collectedAt.slice(0, 10)}
            </small>
            <small>{ref.version}</small>
            <p>仅分析授权正文或媒体。链接仅作记录，不读取网页。</p>
          </aside>
          <article>
            {receipt ? (
              <Result receipt={receipt} props={props} state={state} />
            ) : (
              <Brief selection={selection} props={props} run={state.run} />
            )}
          </article>
        </section>
      ) : (
        message !== '正在核对资料与模型…' && <button onClick={state.reset}>重试</button>
      )}
    </main>
  )
}
