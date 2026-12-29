import { useWorkspacePanelActive } from '../app/workbench/blocks/WorkspacePanel.tsx'
import { useRef, useState, useEffect, useCallback, useMemo } from 'react'
import { HistoryExample } from './ui-ux-layout-history.tsx'
import { SwitchExample } from './ui-ux-layout-switch.tsx'
import { createRoot } from 'react-dom/client'
import '@optisensus/ui/tokens.css'
import '@optisensus/ui/styles.css'
import { ProjectToolbar } from '../app/workbench/blocks/WorkspaceBlocks.tsx'
import {
  WorkspaceLayout,
  type CanvasLayoutProps,
  type EditorLayoutProps,
  type BrowserLayoutProps,
  type TimelineLayoutProps,
  type ManagementLayoutProps,
} from '../app/workbench/layouts/WorkspaceLayout.tsx'
import blocks from '../app/workbench/blocks/WorkspaceBlocks.module.css'
import lab from '../app/lab-warm.module.css'
const title = '山谷来信 · 第三幕'
const tools = (
  <>
    <h2>素材</h2>
    <ul className={blocks.list}>
      {['山脊远景', '林间小路', '湖面倒影', '返程列车', '暮色', '灯塔'].map((name) => (
        <li key={name}>
          <button type="button">{name}</button>
        </li>
      ))}
    </ul>
  </>
)
const art = (
  <svg role="img" aria-label="山谷预览" viewBox="0 0 560 270" width="100%">
    <rect width="560" height="270" fill="#ebc79d" />
    <circle cx="375" cy="86" r="43" fill="#fff3c5" />
    <path fill="#c38458" d="M0 84 160 151 255 102 380 158 505 72 560 100V270H0Z" />
    <path fill="#765449" d="M0 156 98 135 300 214 560 115V270H0Z" />
    <path fill="#323b37" d="M0 155 220 231 560 189V270H0Z" />
  </svg>
)
const editor = (
  <>
    {art}
    <label>
      镜头描述
      <textarea rows={3} style={{ display: 'block', width: '100%' }} />
    </label>
  </>
)
const properties = (
  <>
    <h2>属性</h2>
    <label>
      时长（秒）
      <input type="number" defaultValue={5} />
    </label>
  </>
)
const submit = (
  <button type="button" className="os-button os-button--primary">
    确认生成
  </button>
)
const fee = '预估费用 ¥0.18'
const toolbar = (
  <ProjectToolbar
    title={title}
    actions={<button className="os-button os-button--secondary">保存草稿</button>}
  />
)
const assets = { label: '选择素材', children: tools }
const inspector = { label: '调整属性', children: properties }
const shared = { toolbar, assets, inspector, cost: fee, actions: submit }
const nodes = (
  <svg role="img" aria-label="已连接的镜头节点" viewBox="0 0 680 450" width="100%">
    <defs>
      <pattern id="dots" width="20" height="20" patternUnits="userSpaceOnUse">
        <circle cx="2" cy="2" r="1" fill="var(--os-color-border-strong)" />
      </pattern>
    </defs>
    <rect width="680" height="450" fill="url(#dots)" />
    <path d="M210 130 C330 130 310 290 430 290" stroke="var(--os-color-accent)" strokeWidth="3" fill="none" />
    {[
      ['山脊远景', 60, 100],
      ['生成分镜', 430, 260],
    ].map(([name, x, y]) => (
      <g key={name} transform={'translate(' + x + ' ' + y + ')'}>
        <rect width="150" height="60" rx="8" fill="var(--os-color-surface)" stroke="var(--os-color-accent)" />
        <text x="16" y="37" fontSize="18" fill="currentColor">
          {name}
        </text>
      </g>
    ))}
  </svg>
)
const prices = (
  <table className={blocks.table}>
    <thead>
      <tr>
        <th>版本</th>
        <th>估价</th>
        <th>状态</th>
      </tr>
    </thead>
    <tbody>
      {Array.from({ length: 60 }, (_, i) => (
        <tr key={i}>
          <td>estimate-{60 - i}</td>
          <td>¥0.18</td>
          <td>已启用</td>
        </tr>
      ))}
    </tbody>
  </table>
)

// 历史、草稿、任务和费用留在调用域。只交出已获准的插槽，禁用中不接受第二次提交。
const canvas: CanvasLayoutProps = { variant: 'canvas', ...shared, label: '节点画布', children: nodes }
const editorPage: EditorLayoutProps = { variant: 'editor', ...shared, label: '主编辑', children: editor }
const timeline: TimelineLayoutProps = {
  variant: 'timeline',
  ...shared,
  label: '精确定位',
  player: art,
  timeline: (
    <label>
      镜头 03 · 00:08 <input type="range" aria-label="帧位置" defaultValue={48} style={{ width: '100%' }} />
    </label>
  ),
  children: (
    <>
      <button>上一帧</button> <button>下一帧</button>
    </>
  ),
}
const browser: BrowserLayoutProps = {
  variant: 'browser',
  label: '素材结果',
  toolbar: <ProjectToolbar title="素材库" actions={<button>搜索</button>} />,
  filters: {
    label: '筛选',
    children: (
      <label>
        名称
        <input defaultValue="山脊" />
      </label>
    ),
  },
  inspector: { label: '素材详情', children: <p>山脊远景 · 版本 3</p> },
  actions: <button>选用素材</button>,
  children: (
    <>
      {art}
      <p>山脊远景 · 00:08</p>
    </>
  ),
}
const management: ManagementLayoutProps = {
  variant: 'management',
  scroll: 'viewport',
  label: '价格版本',
  toolbar: <ProjectToolbar title="价格设置" actions={<button>保存草稿</button>} />,
  inspector: { label: '版本详情', children: <p>供应商报价 · 只读</p> },
  actions: <button>查询价格</button>,
  children: prices,
}
const samples = {
  canvas,
  editor: editorPage,
  timeline,
  browser,
  management,
  readonly: {
    variant: 'editor' as const,
    label: '只读结果',
    toolbar: <h1>只读作品</h1>,
    children: art,
    cost: false,
    actions: false,
  },
}
const messages = {
  empty: '尚未添加素材',
  loading: '正在读取项目',
  error: '项目读取失败',
  forbidden: '没有项目访问权限',
  'session-expired': '登录已过期',
  'offline-recovery': '正在恢复连接',
  'in-progress': '处理进行中',
}
function AccessExample() {
  const [state, setState] = useState<keyof typeof messages | 'ready' | 'revoked'>('ready')
  const [reads, setReads] = useState(0)
  const kind = state === 'revoked' ? 'forbidden' : state
  const retry = useCallback(() => {
    setReads((n) => n + 1)
    setState('ready')
  }, [])
  const placeholder = useMemo(
    () =>
      kind === 'ready'
        ? undefined
        : {
            kind,
            title: state === 'revoked' ? '项目权限已撤销' : messages[kind],
            actions:
              kind === 'error'
                ? [{ label: '重试读取', onClick: retry }]
                : kind === 'empty'
                  ? [{ label: '选择素材', onClick: () => setState('ready') }]
                  : [],
          },
    [state, kind, retry],
  )
  return (
    <>
      <label>
        访问状态
        <select value={state} onChange={(e) => setState(e.currentTarget.value as typeof state)}>
          {['ready', ...Object.keys(messages), 'revoked'].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <output aria-label="重试次数">{reads}</output>
      <WorkspaceLayout {...editorPage} state={placeholder} />
    </>
  )
}
function Continuous() {
  const [compact, setCompact] = useState(false)
  const [submitted, setSubmitted] = useState(0)
  const action = (
    <button disabled={submitted > 0} onClick={() => setSubmitted((n) => n + 1)}>
      提交 {submitted}
    </button>
  )
  return (
    <>
      <button onClick={() => setCompact(!compact)}>切换排布</button>
      <WorkspaceLayout variant={compact ? 'canvas' : 'editor'} {...shared} label="创作区" actions={action}>
        {editor}
        <input type="file" aria-label="本地素材" />
        <video aria-label="预览片段" muted />
      </WorkspaceLayout>
    </>
  )
}

const scene = document.body.dataset.scene ?? 'editor'
function Probe({ read, listen }: { read: () => void; listen: (value: number) => void }) {
  const active = useWorkspacePanelActive()
  useEffect(() => read(), [read])
  useEffect(() => {
    if (!active) return
    listen(1)
    return () => listen(0)
  }, [active, listen])
  return (
    <label>
      素材名称
      <input />
    </label>
  )
}
function ActivityExample() {
  const [reads, setReads] = useState(0)
  const [listening, listen] = useState(0)
  const read = useCallback(() => setReads((value) => value + 1), [])
  const panel = useMemo(
    () => ({ label: '选择素材', children: <Probe read={read} listen={listen} /> }),
    [read],
  )
  return (
    <WorkspaceLayout
      variant="canvas"
      label="画布"
      toolbar={toolbar}
      assets={panel}
      actions={
        <output data-testid="activity">
          {reads} / {listening}
        </output>
      }
    >
      {art}
    </WorkspaceLayout>
  )
}

function PreviewExample() {
  const [result, setResult] = useState('')
  const [writes, setWrites] = useState(0)
  const [shot, setShot] = useState('山脊远景')
  const draft = useRef<HTMLTextAreaElement>(null)
  function confirm() {
    if (result || !draft.current?.value) return
    setResult(shot + ' · ' + draft.current.value)
    setWrites((n) => n + 1)
  }
  function resume() {
    setResult('')
    draft.current?.focus()
  }
  return (
    <WorkspaceLayout
      variant="editor"
      label="镜头"
      toolbar={toolbar}
      cost={fee}
      actions={
        result ? <button onClick={resume}>返回编辑</button> : <button onClick={confirm}>确认预览</button>
      }
    >
      {art}
      <label>
        镜头素材
        <select value={shot} disabled={!!result} onChange={(e) => setShot(e.currentTarget.value)}>
          <option>山脊远景</option>
          <option>湖面倒影</option>
        </select>
      </label>
      <label>
        镜头描述
        <textarea ref={draft} readOnly={!!result} />
      </label>
      <output>
        预览 {writes} 次 {result}
      </output>
    </WorkspaceLayout>
  )
}
function FlowExample() {
  const [placement, setPlacement] = useState<'before' | 'after' | 'bottom'>('before')
  const panel = useMemo(
    () => ({
      label: '工作流工具',
      placement,
      children: (
        <div className={blocks.list}>
          <label>
            模板名称
            <input defaultValue="山谷来信" />
          </label>
          <div aria-label="节点列表" role="region" style={{ maxHeight: 96, overflow: 'auto' }}>
            {Array.from({ length: 20 }, (_, i) => (
              <div key={i}>画布节点 {i + 1}</div>
            ))}
          </div>
        </div>
      ),
    }),
    [placement],
  )
  return (
    <main className={lab.root}>
      <WorkspaceLayout
        variant="canvas"
        label="运行区"
        tools={panel}
        inspector={inspector}
        toolbar={
          <ProjectToolbar
            title="图片工作流"
            actions={
              <>
                <button onClick={() => setPlacement('before')}>模板优先</button>
                <button onClick={() => setPlacement('after')}>运行优先</button>
                <button onClick={() => setPlacement('bottom')}>底部</button>
              </>
            }
          />
        }
      >
        {art}
        <label>
          运行描述
          <input />
        </label>
      </WorkspaceLayout>
    </main>
  )
}
function Example() {
  if (scene === 'flow') return <FlowExample />
  if (scene === 'preview') return <PreviewExample />
  if (scene === 'activity') return <ActivityExample />
  if (scene === 'states') return <AccessExample />
  if (scene === 'continuity') return <Continuous />
  if (scene === 'switch') return <SwitchExample />
  const sample = samples[scene as keyof typeof samples]
  return (
    <main className={lab.root}>
      {scene === 'history' ? <HistoryExample /> : <WorkspaceLayout {...sample} />}
    </main>
  )
}
createRoot(document.body).render(<Example />)
