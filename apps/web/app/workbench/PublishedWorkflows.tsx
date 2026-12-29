'use client'

import { useEffect, useState } from 'react'
import {
  createWorkflowRun,
  listPublished,
  readPublished,
  publishDefinition,
  fetchWorkflowSample,
} from '../../lib/workflow-client.ts'
import type { WorkflowRun, WorkflowSample } from '../../lib/workflow-types.ts'
import styles from './PublishedWorkflows.module.css'

type Saved = Awaited<ReturnType<typeof readPublished>>
type Props = {
  base: string
  configure: boolean
  sample?: WorkflowSample
  onRun?: ((run: WorkflowRun) => void) | undefined
}

function field(data: FormData, name: string) {
  const value = data.get(name)
  return typeof value === 'string' ? value.trim() : ''
}

function message(error: unknown) {
  if (error instanceof SyntaxError) return '请检查 JSON 格式。'
  return error instanceof Error ? error.message : '请求未完成，请刷新核对。'
}

function useCatalog(base: string, sample?: WorkflowSample) {
  const [catalog, setCatalog] = useState<Awaited<ReturnType<typeof listPublished>>>([])
  const [current, setCurrent] = useState<Saved>()
  const [example, setExample] = useState(sample)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  useEffect(() => {
    let active = true
    async function load() {
      try {
        const [entries, initial] = await Promise.all([
          listPublished(base),
          sample ?? fetchWorkflowSample(base),
        ])
        const first = entries[0]
        const saved = first ? await readPublished(base, first.workflowId) : undefined
        if (!active) return
        setCatalog(entries)
        setExample(initial)
        setCurrent(saved)
      } catch (e) {
        if (active) setError(message(e))
      } finally {
        if (active) setBusy(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [base, sample])
  async function choose(key: string) {
    const saved = key ? await readPublished(base, key) : undefined
    setCurrent(saved)
  }
  function save(next: Saved) {
    setCatalog((rows) => [next, ...rows.filter((row) => row.workflowId !== next.workflowId)])
    setCurrent(next)
  }
  return { catalog, selected: current?.workflowId ?? '', current, example, error, busy, choose, save }
}

function useEditor({ base, sample }: Props) {
  const state = useCatalog(base, sample)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const { current } = state
  async function submit(task: () => Promise<void>) {
    if (pending) return
    setPending(true)
    setNotice('')
    setError('')
    try {
      await task()
    } catch (e) {
      setError(message(e))
    } finally {
      setPending(false)
    }
  }
  async function publish(data: FormData) {
    const definition: unknown = JSON.parse(field(data, 'definition'))
    const saved = await publishDefinition(base, field(data, 'name'), definition, current)
    state.save({ ...saved, definition })
    setNotice('已发布版本 v' + saved.latestVersion)
  }

  return { state, pending, error, notice, submit, publish, setNotice }
}
type Editor = ReturnType<typeof useEditor>
function Picker({ editor, configure }: { editor: Editor; configure: boolean }) {
  const { state, pending, submit } = editor
  const { current } = state
  return (
    <>
      <label>
        选择工作流
        <select
          disabled={pending}
          value={state.selected}
          onChange={(event) => {
            const value = event.target.value
            void submit(() => state.choose(value))
          }}
        >
          {configure && <option value="">从样例新建</option>}
          {!configure && !current && <option value="">暂无已发布的工作流</option>}
          {state.catalog.map((row) => (
            <option key={row.workflowId} value={row.workflowId}>
              {row.name} · v{row.latestVersion}
            </option>
          ))}
        </select>
      </label>
      {current && <span>当前版本 v{current.latestVersion}</span>}
    </>
  )
}
function Definition({
  editor,
  configure,
  example,
}: {
  editor: Editor
  configure: boolean
  example: WorkflowSample
}) {
  const { state, pending, submit, publish } = editor
  const { current } = state
  return (
    <>
      {configure ? (
        <form
          key={state.selected + ':' + current?.latestVersion}
          onSubmit={(event) => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            void submit(() => publish(data))
          }}
        >
          {!current && (
            <label>
              工作流名称
              <input required name="name" defaultValue={example.name} />
            </label>
          )}
          <label>
            步骤与节点映射（JSON）
            <textarea
              rows={7}
              name="definition"
              required
              defaultValue={JSON.stringify(current?.definition ?? example.definition, null, 2)}
            />
          </label>
          <button className="os-button os-button--secondary" disabled={pending}>
            {current ? '发布新版本' : '发布新工作流'}
          </button>
        </form>
      ) : (
        current && (
          <details>
            <summary>查看定义</summary>
            <pre>{JSON.stringify(current.definition, null, 2)}</pre>
          </details>
        )
      )}
    </>
  )
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function parseObject(raw: string) {
  try {
    const value: unknown = JSON.parse(raw)
    return record(value) ? value : null
  } catch {
    return null
  }
}
function runFields(definition: unknown) {
  if (!record(definition) || !Array.isArray(definition.inputs)) return []
  return definition.inputs.flatMap((item: unknown) => {
    if (!record(item) || typeof item.name !== 'string') return []
    if (item.type === 'text') return [{ name: item.name, media: false }]
    if (item.type === 'media-source') return [{ name: item.name, media: true }]
    return []
  })
}

function mediaLabel(name: string) {
  return name === 'source' ? '媒体版本编号' : name + ' · 媒体版本编号'
}

function inputValue(value: unknown, media: boolean) {
  const source = media && record(value) ? value : null
  const text = media ? source?.versionId : value
  return { source, text: typeof text === 'string' ? text : '' }
}
function RunInputs({ definition, initial }: { definition: unknown; initial: WorkflowSample['inputs'] }) {
  const [raw, setRaw] = useState(() => JSON.stringify(initial, null, 2))
  const inputs = parseObject(raw)
  const fields = runFields(definition)
  return (
    <>
      {fields.map(({ name, media }) => {
        const { source, text } = inputValue(inputs?.[name], media)
        const label = media ? mediaLabel(name) : name
        return (
          <label key={name}>
            {label}
            <input
              disabled={!inputs || (media && !source)}
              value={text}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault()
              }}
              onChange={(event) => {
                const next = event.target.value
                setRaw(
                  JSON.stringify(
                    { ...inputs, [name]: source ? { ...source, versionId: next } : next },
                    null,
                    2,
                  ),
                )
              }}
            />
            {inputs && media && !source && <span>请在原始参数中填写完整媒体引用。</span>}
          </label>
        )
      })}
      <details open={fields.length === 0}>
        <summary>原始参数（JSON）</summary>
        <label>
          本次运行参数（JSON）
          <textarea
            required
            name="inputs"
            onInvalid={(event) => event.currentTarget.closest('details')?.setAttribute('open', '')}
            rows={4}
            value={raw}
            onChange={(event) => setRaw(event.target.value)}
          />
        </label>
      </details>
      {!inputs && <span role="alert">请检查原始参数，需填写 JSON 对象。</span>}
    </>
  )
}

function Run({ editor, example, onRun, base }: Props & { editor: Editor; example: WorkflowSample }) {
  const { state, pending, submit, setNotice } = editor
  const { current } = state
  return (
    <>
      {current && onRun && (
        <form
          key={state.selected}
          onSubmit={(event) => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            void submit(async () => {
              const inputs: unknown = JSON.parse(field(data, 'inputs'))
              onRun(await createWorkflowRun(base, current.workflowId, inputs))
              setNotice('运行已创建')
            })
          }}
        >
          <RunInputs definition={current.definition} initial={example.inputs} />
          <button disabled={pending} className="os-button os-button--primary">
            运行已发布版本
          </button>
        </form>
      )}
    </>
  )
}
export function PublishedWorkflows(props: Props) {
  const editor = useEditor(props)
  const { state, error, notice } = editor
  const { example } = state
  if (state.busy) return <p>正在获取工作流…</p>
  if (!example) return <p role="alert">{state.error}</p>
  return (
    <section className={styles.panel}>
      <div className={styles.heading}>
        <h2>已发布工作流</h2>
        <Picker editor={editor} configure={props.configure} />
      </div>
      {state.error && <p role="alert">{state.error}</p>}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      <div className={styles.editors}>
        <Definition editor={editor} configure={props.configure} example={example} />
        <Run {...props} editor={editor} example={example} />
      </div>
    </section>
  )
}
