import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { useWorkspacePanelActive, type WorkspacePanelProps } from '../app/workbench/blocks/WorkspacePanel.tsx'
import { WorkspaceLayout, type WorkspaceRootProps } from '../app/workbench/layouts/WorkspaceLayout.tsx'
import lab from '../app/lab-warm.module.css'

export type FoundationScene = 'embedded' | 'persistent' | 'embedded-activity'
export function isFoundationScene(scene: string): scene is FoundationScene {
  return scene === 'embedded' || scene === 'persistent' || scene === 'embedded-activity'
}

const embeddedInputStyle: CSSProperties = { font: 'inherit' }
const embeddedRootProps: WorkspaceRootProps = {
  id: 'embedded-root',
  className: 'caller-embedded',
  'data-testid': 'embedded-root',
  'data-caller': 'kept',
  style: {
    fontSize: '19px',
    padding: '13px',
    overflowWrap: 'normal',
    fontVariantNumeric: 'normal',
  },
}
const persistentRootProps: WorkspaceRootProps = {
  'data-testid': 'persistent-root',
  style: { '--workspace-gap': '16px' } as CSSProperties,
}
const embeddedChildren = (
  <>
    <label>
      嵌入输入
      <input defaultValue="保留" style={embeddedInputStyle} />
    </label>
    <output data-testid="container-probe">容器探针</output>
  </>
)
const persistentFields = (
  <>
    <label>
      模板名称
      <input defaultValue="山谷来信" />
    </label>
    <label>
      本地文件
      <input type="file" />
    </label>
    <video aria-label="预览片段" muted />
  </>
)
const persistentInspector: WorkspacePanelProps = {
  label: '常驻检查器',
  collapsible: false,
  presentation: 'inline',
  narrowPlacement: 'after',
  children: (
    <label>
      检查器备注
      <textarea />
    </label>
  ),
}

function persistentAssets(placement: 'before' | 'after'): WorkspacePanelProps {
  return {
    label: '常驻素材',
    collapsible: false,
    presentation: 'inline',
    narrowPlacement: placement,
    children: persistentFields,
  }
}

function EmbeddedToolbar({ onVariant, onContainer }: { onVariant: () => void; onContainer: () => void }) {
  return (
    <div>
      <h1>嵌入布局</h1>
      <button type="button" onClick={onVariant}>
        切换变体
      </button>
      <button type="button" onClick={onContainer}>
        切换容器
      </button>
    </div>
  )
}

function EmbeddedLayout({
  variant,
  containerQuery,
  onVariant,
  onContainer,
}: {
  variant: 'canvas' | 'editor'
  containerQuery: 'none' | 'workspace'
  onVariant: () => void
  onContainer: () => void
}) {
  const toolbar = <EmbeddedToolbar onVariant={onVariant} onContainer={onContainer} />
  if (variant === 'canvas')
    return (
      <WorkspaceLayout
        variant="canvas"
        mode="embedded"
        containerQuery={containerQuery}
        label="嵌入工作区"
        rootProps={embeddedRootProps}
        toolbar={toolbar}
      >
        {embeddedChildren}
      </WorkspaceLayout>
    )
  return (
    <WorkspaceLayout
      variant="editor"
      mode="embedded"
      containerQuery={containerQuery}
      label="嵌入工作区"
      rootProps={embeddedRootProps}
      toolbar={toolbar}
    >
      {embeddedChildren}
    </WorkspaceLayout>
  )
}

function EmbeddedExample() {
  const [variant, setVariant] = useState<'canvas' | 'editor'>('canvas')
  const [containerQuery, setContainerQuery] = useState<'none' | 'workspace'>('none')
  return (
    <main className={lab.root}>
      <EmbeddedLayout
        variant={variant}
        containerQuery={containerQuery}
        onVariant={() => setVariant((value) => (value === 'canvas' ? 'editor' : 'canvas'))}
        onContainer={() => setContainerQuery((value) => (value === 'none' ? 'workspace' : 'none'))}
      />
    </main>
  )
}

function PersistentToolbar({ onPlacement, onVariant }: { onPlacement: () => void; onVariant: () => void }) {
  return (
    <div>
      <h1>常驻布局</h1>
      <button type="button" onClick={onPlacement}>
        切换素材位置
      </button>
      <button type="button" onClick={onVariant}>
        切换变体
      </button>
    </div>
  )
}

function PersistentContent({ art }: { art: ReactNode }) {
  return (
    <div data-testid="persistent-content">
      <label>
        运行描述
        <textarea />
      </label>
      {art}
    </div>
  )
}

function PersistentExample({ art }: { art: ReactNode }) {
  const [variant, setVariant] = useState<'canvas' | 'editor'>('canvas')
  const [placement, setPlacement] = useState<'before' | 'after'>('before')
  const assets = useMemo(() => persistentAssets(placement), [placement])
  return (
    <main className={lab.root}>
      <WorkspaceLayout
        variant={variant}
        mode="embedded"
        containerQuery="workspace"
        scroll="shared"
        label="共享滚动区"
        assets={assets}
        inspector={persistentInspector}
        rootProps={persistentRootProps}
        toolbar={
          <PersistentToolbar
            onPlacement={() => setPlacement((value) => (value === 'before' ? 'after' : 'before'))}
            onVariant={() => setVariant((value) => (value === 'canvas' ? 'editor' : 'canvas'))}
          />
        }
      >
        <PersistentContent art={art} />
      </WorkspaceLayout>
    </main>
  )
}

function PanelProbe({ read, listen }: { read: () => void; listen: (value: number) => void }) {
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

export function usePanelProbe(
  label: string,
  read: () => void,
  listen: (value: number) => void,
): WorkspacePanelProps {
  return useMemo(
    () => ({ label, children: <PanelProbe read={read} listen={listen} /> }),
    [label, read, listen],
  )
}

function EmbeddedActivityExample({ art }: { art: ReactNode }) {
  const [reads, setReads] = useState(0)
  const [listening, listen] = useState(0)
  const read = useCallback(() => setReads((value) => value + 1), [])
  const panel = usePanelProbe('嵌入素材', read, listen)
  return (
    <main className={lab.root}>
      <WorkspaceLayout
        variant="canvas"
        mode="embedded"
        label="嵌入画布"
        toolbar={<h1>嵌入活动</h1>}
        assets={panel}
        actions={
          <output data-testid="embedded-activity">
            {reads} / {listening}
          </output>
        }
      >
        {art}
      </WorkspaceLayout>
    </main>
  )
}

export function FoundationExample({ scene, art }: { scene: FoundationScene; art: ReactNode }) {
  if (scene === 'embedded') return <EmbeddedExample />
  if (scene === 'persistent') return <PersistentExample art={art} />
  return <EmbeddedActivityExample art={art} />
}
