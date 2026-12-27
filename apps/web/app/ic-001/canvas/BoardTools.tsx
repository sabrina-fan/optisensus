import { DeliveryPanel } from '../../workbench/DeliveryPanel.tsx'
import { PromptPanel } from '../../workbench/prompts/PromptPanel.tsx'
import { PersonalAssetsPanel } from '../../workbench/personal-assets/PersonalAssetsPanel.tsx'
import type { PersonalAssetEntryView } from '../../../lib/personal-assets-model.ts'
import { useToolPopup } from './use-tool-popup.ts'
import { useRef, useState, type RefObject } from 'react'
import { creationLinks, workspaceTools } from '../../workbench/[workbench]/project-links.ts'
import type { CanvasWorkspaceController } from './use-canvas-workspace.ts'
import type { Board } from './use-board.ts'
import { kinds, type Kind, type Point } from './board-model.ts'
import styles from './Board.module.css'

export function CreativeLinks({
  state,
  b,
  trigger,
  close,
}: {
  state: CanvasWorkspaceController
  b: Board
  trigger: RefObject<HTMLButtonElement | null>
  close: () => void
}) {
  const panel = useToolPopup(trigger, close)
  return (
    <div className={styles.links} ref={panel}>
      <CreativeActions state={state} b={b} />
    </div>
  )
}
function CreativeActions({ state, b }: { state: CanvasWorkspaceController; b: Board }) {
  const [source, set] = useState<'assets' | 'prompts' | 'delivery' | null>(null)
  const workspace = state.activeWorkspace
  if (!workspace) return null
  const query = '?workspaceId=' + encodeURIComponent(workspace.id)
  return (
    <>
      {workspaceTools('ic', workspace.id)
        .slice(1)
        .map((link) => (
          <a key={link.href} href={link.href}>
            {link.label}
          </a>
        ))}
      <a href={'/workbench/cy' + query}>工程剪辑 · 选择 CY 项目</a>
      {workspace.detail && (
        <>
          <button
            aria-expanded={source === 'assets'}
            onClick={() => set(source === 'assets' ? null : 'assets')}
          >
            我的素材
          </button>
          <button
            aria-expanded={source === 'prompts'}
            onClick={() => set(source === 'prompts' ? null : 'prompts')}
          >
            提示词库
          </button>
          <button
            aria-expanded={source === 'delivery'}
            onClick={() => set(source === 'delivery' ? null : 'delivery')}
          >
            交付归档
          </button>
          {source === 'delivery' && <DeliveryPanel detail={workspace.detail} />}
          {source === 'assets' && (
            <PersonalAssetsPanel
              detail={workspace.detail}
              onInsert={
                state.canWrite && !b.locked
                  ? (entry: PersonalAssetEntryView) => {
                      b.insertPersonal(entry)
                    }
                  : undefined
              }
            />
          )}
          {source === 'prompts' && <PromptPanel detail={workspace.detail} />}
        </>
      )}
      {workspace.projects?.map((p) => {
        const root = '/workbench/ic/projects/' + encodeURIComponent(p.id)
        return (
          <section key={p.id}>
            <strong>{p.name}</strong>
            <a href={root + '/video' + query}>AI 视频创作</a>
            <a href={root + '/image-workflows' + query}>图片工作流</a>
            {creationLinks('ic', workspace.id, p.id).map((link) => (
              <a href={link.href} key={link.href}>
                {link.label}
              </a>
            ))}
          </section>
        )
      })}
      {!workspace.projects?.length && <p>视频创作、图片工作流和脚本视频需要先建立项目。</p>}
      <a href={'/workbench/ic' + query}>工作台项目</a>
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
