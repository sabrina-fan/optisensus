import { createRoot } from 'react-dom/client'
import {
  ActionButton,
  FormMessage,
  StateView,
  TextField,
  SelectField,
  TextAreaField,
  Dialog,
  Drawer,
  Menu,
  TechnicalDetails,
} from '@optisensus/ui'
import { useState, useRef, useMemo, useEffect } from 'react'
const id = 'clip-' + '0123456789ABCDEF'.repeat(6)
const spacing = { marginTop: 16 } as const
const counter = { display: 'flex', gap: 16, alignItems: 'center' } as const
const example = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr)',
  gap: 'var(--os-space-4,16px)',
  maxWidth: 760,
} as const
const actions = { display: 'flex', flexWrap: 'wrap', gap: 8 } as const
const titles = {
  loading: '正在核对记录',
  empty: '还没有交付记录',
  forbidden: '当前账号无查看权限',
  'session-expired': '登录已过期',
  'offline-recovery': '连接恢复中',
  'in-progress': '正在导出',
}
function Layers() {
  const [open, setOpen] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [menu, setMenu] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [selected, setSelected] = useState('')
  const first = useRef<HTMLTextAreaElement>(null)
  const items = useMemo(
    () =>
      ['复制', '删除', '查看'].map((label) => ({
        label,
        disabled: label === '删除',
        onSelect: () => setSelected(label),
      })),
    [],
  )
  const trigger = useRef<HTMLButtonElement>(null)
  return (
    <>
      <ActionButton label="编辑" onClick={() => setOpen(true)} />
      <Dialog
        title="编辑交付说明"
        open={open}
        onClose={() => setOpen(false)}
        initialFocusRef={first}
        onBeforeClose={() => !dirty}
      >
        <TextAreaField label="说明" ref={first} onChange={(v) => setDirty(Boolean(v))} hint="清空后可退出" />
        <button style={spacing} className="os-button os-button--secondary" onClick={() => setDrawer(true)}>
          核对
        </button>
        <Drawer title="资源信息" open={drawer} onClose={() => setDrawer(false)}>
          <p>{id}</p>
        </Drawer>
      </Dialog>
      <button
        className="os-button os-button--secondary"
        ref={trigger}
        aria-haspopup="menu"
        aria-expanded={menu}
        onClick={() => setMenu(true)}
      >
        更多
      </button>
      <Menu title="操作" triggerRef={trigger} open={menu} onClose={() => setMenu(false)} items={items} />
      <output>{selected}</output>
    </>
  )
}
function Retry() {
  const [calls, setCalls] = useState(0)
  const finish = useRef<() => void>(() => {})
  return (
    <>
      <StateView
        kind="error"
        headingLevel={2}
        title="交付失败"
        description={'未找到资源 ' + id}
        onRetry={async () => {
          setCalls((c) => c + 1)
          await new Promise<void>((resolve) => {
            finish.current = resolve
          })
        }}
        details={id}
      />
      <div style={counter}>
        <span>请求 {calls} 次</span>
        <button className="os-button os-button--secondary" onClick={() => finish.current()}>
          结束请求
        </button>
      </div>
    </>
  )
}
function Fixture() {
  const [name, setName] = useState('片头 / Studio 03')
  return (
    <main className="os-main" style={example}>
      <h1>交付记录</h1>
      <div className="head">
        当前选择 <code>{name}</code>
      </div>
      <TextField
        label="作品名称"
        value={name}
        onChange={setName}
        type="text"
        testId="name"
        autoComplete="off"
        hint="可稍后补充"
      />
      <ActionButton label="继续编辑并核对当前工作空间中尚未完成的交付内容与全部授权记录" />
      <ActionButton label="保存草稿" size="small" testId="small-action" />
      <FormMessage kind="info" testId="info-notice">
        权限已更新
      </FormMessage>
      <Retry />
      <SelectField label="目标" error="缺少授权">
        <option>{id}</option>
      </SelectField>
      <div style={actions}>
        <Layers />
        <Access />
      </div>
      <Inspection />
      {(['loading', 'empty', 'forbidden', 'session-expired', 'offline-recovery', 'in-progress'] as const).map(
        (kind) => (
          <StateView key={kind} kind={kind} title={titles[kind]} headingLevel={2} compact />
        ),
      )}
    </main>
  )
}
createRoot(document.body).render(<Fixture />)

function Access() {
  const [allowed, allow] = useState(true)
  const [open, setOpen] = useState(false)
  const [checks, setChecks] = useState(0)
  const [confirmed, confirm] = useState(0)
  const [resolved, resolve] = useState(false)
  const finish = useRef<() => void>(() => {})
  const fallback = useRef<HTMLButtonElement>(null)
  return (
    <>
      {allowed && <ActionButton variant="secondary" label="受限操作" onClick={() => setOpen(true)} />}
      <ActionButton
        ref={fallback}
        variant="ghost"
        label="返回列表"
        onClick={() => {
          finish.current()
          resolve(true)
        }}
      />
      <Dialog
        title="操作确认"
        fallbackFocusRef={fallback}
        open={open && allowed}
        onClose={() => confirm((n) => n + 1)}
        onBeforeClose={() => {
          setChecks((n) => n + 1)
          return new Promise<boolean>((ok) => {
            finish.current = () => ok(true)
          })
        }}
      >
        <p>核对 {checks} 次</p>
        <ActionButton label="撤销授权" onClick={() => allow(false)} />
      </Dialog>
      {resolved && <p>确认 {confirmed} 次</p>}
    </>
  )
}

function Inspection() {
  const [reads, setReads] = useState(0)
  return (
    <>
      <TechnicalDetails summary="任务信息">
        <Receipt record={setReads} />
      </TechnicalDetails>
      <span>读取 {reads} 次</span>
    </>
  )
}
function Receipt({ record }: { record: React.Dispatch<React.SetStateAction<number>> }) {
  useEffect(() => {
    record((n) => n + 1)
  }, [record])
  return <span>{id}</span>
}
