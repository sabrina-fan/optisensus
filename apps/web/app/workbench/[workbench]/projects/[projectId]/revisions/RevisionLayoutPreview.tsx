'use client'
import { useState } from 'react'
import { prepareLayout } from '../../../../../../lib/edit-revision-client.ts'
import type { RevisionWorkspaceData } from '../../../../../../lib/edit-revision-types.ts'
import styles from './edit-revision.module.css'

type Result = Awaited<ReturnType<typeof prepareLayout>>
export function useLayoutPreview(
  base: string,
  edit: RevisionWorkspaceData['edit'],
  busy: boolean,
  clear: () => void,
) {
  const [slot, choose] = useState('')
  const [result, setResult] = useState<(Result & { key: string }) | null>(null)
  const [pending, setPending] = useState(false)
  const [error, showError] = useState('')
  const key = JSON.stringify([base, edit.version, edit.animationSnapshotDigest, slot])
  const current = result?.key === key ? result : null
  const choices = edit.stage === 'screenshots' ? edit.layoutChoices : undefined
  const reset = (value: string) => {
    clear()
    choose(value)
    setResult(null)
    showError('')
  }
  const prepare = async () => {
    reset(slot)
    setPending(true)
    try {
      const value = await prepareLayout(base, edit.version, slot)
      const image = new Image()
      image.src = value.previewUrl
      await image.decode().catch(() => {
        throw new Error('预览图片无法加载，请重新生成')
      })
      setResult({ ...value, key })
    } catch (e) {
      showError(e instanceof Error ? e.message : '生成预览失败')
    } finally {
      setPending(false)
    }
  }
  const control = choices?.length ? (
    <LayoutChoice {...{ choices, slot, busy, pending, prepare, current, error, showError, reset }} />
  ) : null
  return { control, pending, preview: choices?.some((c) => c.slot === slot) ? current?.preview : undefined }
}

type ChoiceProps = {
  choices: NonNullable<RevisionWorkspaceData['edit']['layoutChoices']>
  slot: string
  busy: boolean
  pending: boolean
  prepare: () => Promise<void>
  current: Result | null
  error: string
  showError: (message: string) => void
  reset: (value: string) => void
}

function LayoutChoice({
  choices,
  slot,
  busy,
  pending,
  prepare,
  current,
  error,
  showError,
  reset,
}: ChoiceProps) {
  const chosen = choices.find((c) => c.slot === slot)
  return (
    <>
      <label className={styles.field}>
        <span>排版方案</span>
        <select value={slot} disabled={pending || busy} onChange={(e) => reset(e.target.value)}>
          <option value="">不附排版图</option>
          {choices.map((c) => (
            <option key={c.slot} value={c.slot}>
              {c.slot} · {c.name}
            </option>
          ))}
        </select>
      </label>
      <FrameLabel chosen={chosen} />
      {slot && (
        <div className={styles.actions}>
          <button
            className="os-button"
            type="button"
            disabled={pending || busy}
            onClick={() => void prepare()}
          >
            {pending ? '正在生成…' : current ? '刷新排版预览' : '生成排版预览'}
          </button>
          <span className={styles.note}>首次生成按取帧计量，不会确认排版或调用改片模型。</span>
        </div>
      )}
      {error && <span role="alert">{error}</span>}
      {current && (
        <img
          className={styles.video}
          src={current.previewUrl}
          alt={'排版 ' + slot + ' 预览'}
          onError={() => {
            reset(slot)
            showError('预览已失效，请重新生成')
          }}
        />
      )}
    </>
  )
}

function FrameLabel({ chosen }: { chosen: ChoiceProps['choices'][number] | undefined }) {
  if (!chosen?.fps || chosen.frame === undefined) return null
  return (
    <span>
      {chosen.reason} · 第 {chosen.frame} 帧 · {(chosen.frame / chosen.fps).toFixed(3)}{' '}
      秒（可在截图审批中换帧）
    </span>
  )
}
