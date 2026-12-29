import { DeliveryPanel } from '../../workbench/DeliveryPanel.tsx'
import { PromptPanel } from '../../workbench/prompts/PromptPanel.tsx'
import { PersonalAssetsPanel } from '../../workbench/personal-assets/PersonalAssetsPanel.tsx'
import { DraftPanel } from '../../workbench/draft/DraftPanel.tsx'
import type { PersonalAssetEntryView } from '../../../lib/personal-assets-model.ts'
import { useToolPopup } from './use-tool-popup.ts'
import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { asRecord, readJsonRecord, type JsonRecord } from '../../../lib/identity-client.ts'
import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { creationLinks, workspaceTools } from '../../workbench/[workbench]/project-links.ts'
import type { CanvasWorkspaceController } from './use-canvas-workspace.ts'
import type { Board } from './use-board.ts'
import { kinds, type Kind, type Point } from './board-model.ts'
import styles from './Board.module.css'
import studio from './CanvasStudio.module.css'

type CreativeProps = { state: CanvasWorkspaceController; b: Board; cyHref: string | undefined }
export function CreativeLinks({
  cyHref,
  state,
  b,
  trigger,
  close,
}: CreativeProps & {
  trigger: RefObject<HTMLButtonElement | null>
  close: () => void
}) {
  const panel = useToolPopup(trigger, close)
  useLayoutEffect(() => {
    const surface = b.surface.current
    const popup = panel.current
    if (!surface || !popup) return
    const selected = surface.querySelector('article[data-selected="true"]')
    if (!selected) return
    const place = () => {
      const area = surface.getBoundingClientRect()
      const node = selected.getBoundingClientRect()
      const left = node.left - area.left
      const right = area.right - node.right
      // Leave a gutter beside the selected node and keep the form wide enough to use.
      const width = Math.max(left, right) - 20
      if (width >= 320) {
        popup.style.setProperty('--free-width', width + 'px')
        popup.dataset.side = left > right ? 'left' : 'right'
        return
      }
      const above = node.top - area.top
      const below = area.bottom - node.bottom
      popup.style.setProperty('--free-height', Math.max(above, below) - 20 + 'px')
      popup.dataset.side = above > below ? 'above' : 'below'
    }
    const watch = new ResizeObserver(place)
    watch.observe(surface)
    place()
    return () => watch.disconnect()
  }, [b.surface, panel])
  return (
    <div className={styles.links + ' ' + studio.creative} ref={panel}>
      <CreativeActions cyHref={cyHref} state={state} b={b} />
    </div>
  )
}
function CreativeActions({ state, b, cyHref }: CreativeProps) {
  const workspace = state.activeWorkspace
  if (!workspace) return null
  const query = '?workspaceId=' + encodeURIComponent(workspace.id)
  return (
    <>
      <nav className={studio.destinations} aria-label="创作入口">
        {workspaceTools('ic', workspace.id)
          .slice(1)
          .map((link) => (
            <a key={link.href} href={link.href}>
              {link.label}
            </a>
          ))}
        {cyHref && <a href={cyHref}>工程剪辑 · 选择 CY 项目</a>}
      </nav>
      {workspace.detail && <SourcePicker board={b} detail={workspace.detail} />}
      <CreativeProjectLinks projects={workspace.projects} workspaceId={workspace.id} query={query} />
      {!workspace.projects?.length && <p>视频创作、图片工作流和脚本视频需要先建立项目。</p>}
      <a href={'/workbench/ic' + query}>工作台项目</a>
    </>
  )
}

const sources = [
  ['assets', '我的素材'],
  ['prompts', '提示词库'],
  ['delivery', '交付归档'],
  ['drafts', '离线草稿'],
] as const
type Source = (typeof sources)[number][0]
type SourceScope = {
  board: RefObject<Board | null>
  retained: (source: Source) => boolean
  visit: (source: Source, actor: string) => HTMLDivElement | null
  clear: () => void
}
const SourceContext = createContext<SourceScope | null>(null)

// Only attach the selected panel. A visited form belongs to this canvas, even when
// saving the board replaces its version or the creator closes the tools menu.
export function CanvasSources({
  children,
  state,
}: {
  children: ReactNode
  state: CanvasWorkspaceController
}) {
  const board = useRef<Board | null>(null)
  const actor = useRef<string | null>(null)
  const [panels, setPanels] = useState(new Map<Source, HTMLDivElement>())
  const detail = state.activeWorkspace?.detail
  const scope = useMemo<SourceScope>(
    () => ({
      board,
      clear() {
        setPanels(new Map())
      },
      retained: (source) => panels.has(source),
      visit(source, user) {
        if (actor.current && actor.current !== user) return null
        actor.current = user
        const existing = panels.get(source)
        if (existing) return existing
        const host = document.createElement('div')
        host.dataset.canvasSource = source
        setPanels(new Map(panels).set(source, host))
        return host
      },
    }),
    [panels],
  )
  function insert(entry: PersonalAssetEntryView) {
    board.current?.insertPersonal(entry)
  }
  return (
    <SourceContext.Provider value={scope}>
      {children}
      {detail &&
        Array.from(panels, ([source, host]) =>
          createPortal(
            <SourcePanel
              source={source}
              detail={detail}
              insert={state.canWrite && !state.busy ? insert : undefined}
            />,
            host,
            source,
          ),
        )}
    </SourceContext.Provider>
  )
}

async function sourceActor(detail: WorkbenchDetail, signal: AbortSignal, retained: boolean) {
  const options = { cache: 'no-store', signal } as const
  const base = '/api/workbench/workspaces/' + encodeURIComponent(detail.workspace.id)
  const access = await fetch(base + '/workbenches/ic/projects', options)
  if ([401, 403, 404].includes(access.status)) return null
  if (!access.ok) return undefined
  if (!matchesAccess(await readJsonRecord(access), detail)) return null
  // 已访问的面板含本地输入。项目回执可能在撤权后才抵达，重新挂回前核对当前授权和身份。
  if (retained && !(await currentGrant(detail, signal))) return null
  const session = await fetch('/api/auth/get-session', options)
  if ([401, 403, 404].includes(session.status)) return null
  if (!session.ok) return undefined
  const user = asRecord((await readJsonRecord(session))?.user)
  return typeof user?.id === 'string' ? user.id : null
}

async function currentGrant(detail: WorkbenchDetail, signal: AbortSignal) {
  const response = await fetch('/api/workbench/workbenches', { cache: 'no-store', signal })
  if ([401, 403, 404].includes(response.status)) return false
  if (!response.ok) throw new Error('无法核对权限')
  const spaces = (await readJsonRecord(response))?.workspaces
  const space = Array.isArray(spaces) && spaces.map(asRecord).find((item) => item?.id === detail.workspace.id)
  const entries = space && space.workbenches
  return (
    Array.isArray(entries) &&
    entries.map(asRecord).some((item) => item?.workbench === 'ic' && matchesGrant(item, detail))
  )
}

function matchesAccess(scope: JsonRecord | undefined, detail: WorkbenchDetail) {
  return (
    scope?.status === 'ok' &&
    asRecord(scope.workspace)?.id === detail.workspace.id &&
    matchesGrant(scope, detail)
  )
}
function matchesGrant(scope: JsonRecord, detail: WorkbenchDetail) {
  return (
    scope.entitlementId === detail.entitlementId &&
    scope.role === detail.role &&
    scope.canWrite === detail.canWrite &&
    scope.canConfigure === detail.canConfigure
  )
}

function SourcePicker({ board, detail }: { board: Board; detail: WorkbenchDetail }) {
  const scope = useContext(SourceContext)!
  const [active, show] = useState<Source | null>(null)
  const [error, report] = useState('')
  const slot = useRef<HTMLDivElement>(null)
  const pending = useRef<AbortController | null>(null)
  const current = scope.board
  useLayoutEffect(() => {
    current.current = board
    return () => {
      current.current = null
    }
  }, [current, board])
  useLayoutEffect(() => () => pending.current?.abort(), [])
  async function choose(source: Source) {
    pending.current?.abort()
    slot.current?.replaceChildren()
    report('')
    show(null)
    if (active === source) return
    const request = new AbortController()
    pending.current = request
    const actor = await sourceActor(
      detail,
      AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
      scope.retained(source),
    ).catch(() => undefined)
    if (request.signal.aborted) return
    if (actor === undefined) {
      report('无法核对权限，请重试。')
      return
    }
    const host = actor && scope.visit(source, actor)
    if (!host) {
      scope.clear()
      report('账号或权限已变化，请刷新画布。')
      return
    }
    slot.current?.append(host)
    show(source)
  }
  return (
    <>
      <div className={studio.sources} role="group" aria-label="创作来源">
        {sources.map(([key, label]) => (
          <button key={key} type="button" aria-expanded={active === key} onClick={() => void choose(key)}>
            {label}
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      <div ref={slot} />
    </>
  )
}

function SourcePanel({
  source,
  detail,
  insert,
}: {
  source: Source
  detail: WorkbenchDetail
  insert: ((entry: PersonalAssetEntryView) => void) | undefined
}) {
  if (source === 'delivery') return <DeliveryPanel detail={detail} />
  if (source === 'prompts') return <PromptPanel detail={detail} />
  if (source === 'drafts') return <DraftPanel detail={detail} />
  return <PersonalAssetsPanel detail={detail} onInsert={insert} />
}

function CreativeProjectLinks({
  projects,
  workspaceId,
  query,
}: {
  projects: NonNullable<CanvasWorkspaceController['activeWorkspace']>['projects']
  workspaceId: string
  query: string
}) {
  return (
    <>
      {projects?.map((project) => {
        const root = '/workbench/ic/projects/' + encodeURIComponent(project.id)
        return (
          <section key={project.id}>
            <strong>{project.name}</strong>
            <a href={root + '/video' + query}>AI 视频创作</a>
            <a href={root + '/image-workflows' + query}>图片工作流</a>
            {creationLinks('ic', workspaceId, project.id).map((link) => (
              <a href={link.href} key={link.href}>
                {link.label}
              </a>
            ))}
          </section>
        )
      })}
    </>
  )
}

export const icons: Record<Kind, string> = {
  text: 'T',
  image: '▧',
  video: '▶',
  audio: '♫',
  panorama: '◎',
  director: '◈',
  config: '✦',
  group: '▤',
}
export function NodeChoices({ locked, choose }: { locked: boolean; choose: (type: Kind) => void }) {
  return (
    <>
      {' '}
      {(Object.keys(kinds) as Kind[])
        .filter((k) => k !== 'group')
        .map((type) => (
          <button
            disabled={locked}
            key={type}
            data-kind={type}
            data-icon={icons[type]}
            onClick={() => {
              choose(type)
            }}
            aria-label={'添加' + kinds[type]}
          >
            {kinds[type]}
          </button>
        ))}
    </>
  )
}
export function Creator({ b, point, close }: { b: Board; point?: Point | undefined; close: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className={styles.palette}>
      <NodeChoices
        locked={b.locked}
        choose={(type) => {
          b.add(type, point)
          close()
        }}
      />
      <input
        ref={input}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp,image/gif,audio/*,video/*"
        onChange={(e) => {
          attach(b, e.target.files?.[0], point)
          e.target.value = ''
          close()
        }}
      />
      <button disabled={b.locked} onClick={() => input.current?.click()}>
        导入素材
      </button>
    </div>
  )
}

export function attach(b: Board, file?: File, point?: Point) {
  if (!file || b.locked) return
  const type = file.type.split('/')[0]
  if (type !== 'video' && type !== 'image' && type !== 'audio') return b.report('请选择图片、视频或音频')
  if (type === 'image' && !/^image\/(png|jpeg|gif|webp)$/u.test(file.type))
    return b.report('图片仅支持 PNG、JPEG、GIF 或 WebP')
  if (!file.size || file.size > 512 * 1024)
    return b.report('画布内嵌素材须在 512 KB 内，大文件请通过素材库导入')
  b.report('正在载入 ' + file.name)
  const reader = new FileReader()
  reader.onerror = () => b.report('读取失败，请重新选择素材')
  reader.onload = () => {
    b.report('已添加 ' + file.name)
    b.add(type, point, { dataUrl: reader.result, mimeType: file.type }, file.name)
  }
  reader.readAsDataURL(file)
}

export function Legend({ b, close }: { b: Board; close: () => void }) {
  const [highlight, set] = useState(!!b.highlight)
  return (
    <div className={styles.legend}>
      <button
        aria-pressed={highlight}
        onClick={() => {
          b.mark(undefined)
          set(!highlight)
        }}
      >
        高亮
      </button>
      {highlight ? (
        <div role="group" aria-label="按节点类别高亮" className={styles.palette}>
          {(Object.keys(kinds) as Kind[]).map((type) => (
            <button
              key={type}
              data-kind={type}
              data-icon={icons[type]}
              aria-pressed={b.highlight === type}
              aria-label={'高亮' + kinds[type] + '类节点'}
              onClick={() => b.mark(b.highlight === type ? undefined : type)}
            >
              {kinds[type]}
            </button>
          ))}
        </div>
      ) : (
        <Creator b={b} close={close} />
      )}
    </div>
  )
}
