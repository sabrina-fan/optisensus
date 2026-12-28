import { useState } from 'react'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import type { Data } from './use-media-chat.ts'
import type { Choice } from './MediaChoices.tsx'
import styles from './Media.module.css'
import lab from './AssistantLab.module.css'

function parameters(args: Data) {
  const values = [
    args.title,
    args.size,
    typeof args.count === 'number' ? args.count + ' 张' : null,
    args.seconds === -1 ? '自动时长' : typeof args.seconds === 'number' ? args.seconds + ' 秒' : null,
    typeof args.generateAudio === 'boolean' ? (args.generateAudio ? '带声音' : '静音') : null,
    typeof args.voice === 'string' ? '音色 ' + args.voice : null,
  ]
  return values.filter((v) => typeof v === 'string').join(' · ')
}

export function GenerationSummary({
  args,
  canvas,
  allowed,
}: {
  args: Data
  canvas: CanvasProject
  allowed: string[]
}) {
  const ids: unknown[] = Array.isArray(args.sourceNodeIds) ? args.sourceNodeIds : []
  const nodes = canvas.document.nodes.filter((n) => allowed.includes(n.id))
  return (
    <>
      <p>{parameters(args)}</p>
      <pre data-testid="generation-prompt">{String(args.prompt)}</pre>
      {typeof args.instructions === 'string' ? <p>演绎说明 · {args.instructions}</p> : null}
      {ids.length ? (
        <>
          <p>按以下顺序引用，文字节点不追加到正文。</p>
          <ol data-testid="generation-sources">
            {ids.map((id, i) => {
              const node = nodes.find((n) => n.id === id)
              return <li key={i}>{node ? node.title + ' · ' + node.id : '来源不可用'}</li>
            })}
          </ol>
        </>
      ) : (
        <p>无引用来源</p>
      )}
    </>
  )
}

type Props = {
  video: boolean
  disabled: boolean
  model: Choice | undefined
  request: Data
  onConfirm: (body: Data) => void
}

function confirmLabel(mode: string, count?: number) {
  if (mode === 'quote') return '核对视频费用'
  if (mode === 'split') return '确认逐张调用，接受 ' + count + ' 笔计费'
  if (mode === 'execute') return '确认调用并接受计费'
  return mode === 'draft' ? '确认创建草稿' : '确认本次操作'
}
function actionOf(video: boolean, mode: string) {
  return video && mode === 'execute' ? 'quote' : mode
}
export function GenerationConfirm({ disabled, model, request, onConfirm, video }: Props) {
  const [mode, setMode] = useState('')
  const { turnKey, projectId, expectedVersion } = request
  const count = model?.splitCount
  const execute = mode === (count ? 'split' : 'execute')
  const action = actionOf(video, mode)
  function confirm() {
    if (disabled || !model?.expectedModel || (!execute && mode !== 'draft')) return
    onConfirm({
      turnKey,
      projectId,
      expectedVersion,
      profileKey: model.id,
      expectedModel: model.expectedModel,
      generationMode: action,
      ...(mode === 'split' ? { confirmedCount: count } : {}),
    })
  }
  return (
    <>
      <label>
        本次操作
        <select
          data-testid="generation-mode"
          disabled={disabled || !model}
          value={mode}
          onChange={(e) => setMode(e.target.value)}
        >
          <option value="">请选择</option>
          <option value="draft">仅建草稿，不调用生成模型</option>
          {count ? (
            <option value="split">逐张调用，共 {count} 笔，可能计费</option>
          ) : (
            <option value="execute">调用生成模型，可能计费</option>
          )}
        </select>
      </label>
      {execute ? <ChargeNotice model={model} /> : null}
      <button
        type="button"
        className={lab.primaryButton}
        data-testid="media-confirm"
        disabled={disabled || !mode || !model?.expectedModel}
        onClick={confirm}
      >
        {confirmLabel(action, count)}
      </button>
    </>
  )
}

function ChargeNotice({ model }: Pick<Props, 'model'>) {
  const count = model?.splitCount
  return (
    <p className={styles.cost} role="alert">
      {count ? (
        <strong>
          共 {count} 张，{count} 笔，每笔 1 张。失败时停止，保留已成功的图片。
        </strong>
      ) : null}
      确认后将调用 {model?.name}，消耗模型用量并可能计费。撤销画布变更不会退回用量。
    </p>
  )
}
