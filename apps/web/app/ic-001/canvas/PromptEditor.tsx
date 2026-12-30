import { useRef, useState } from 'react'
import type { CanvasNode } from '../../../lib/canvas-archive-types.ts'
import { promptHint } from '../../../lib/ic/canvas/node-prompt-snapshot.ts'
import styles from './CanvasArchive.module.css'
import board from './Board.module.css'

type Props = { node: CanvasNode; draft: string; locked: boolean; changeDraft: (value: string) => void }

export function PromptEditor(props: Props) {
  const { node, draft, locked, changeDraft } = props
  return (
    <>
      <textarea
        className={styles.select}
        id="node-draft"
        rows={2}
        value={draft}
        placeholder={promptHint(node)}
        disabled={locked}
        onChange={(e) => changeDraft(e.target.value)}
      />
      <ExpandedPrompt {...props} />
    </>
  )
}
function ExpandedPrompt({ node, draft, locked, changeDraft }: Props) {
  const modal = useRef<HTMLDialogElement>(null)
  const [text, setText] = useState('')
  const placeholder = promptHint(node)
  return (
    <>
      <button
        type="button"
        className={styles.button}
        disabled={locked}
        onClick={() => {
          setText(draft)
          modal.current?.showModal()
          modal.current?.querySelector('textarea')?.focus()
        }}
      >
        放大编辑
      </button>
      <dialog
        ref={modal}
        className={board.dialog}
        aria-label="编辑提示词"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <header>
          <strong>编辑提示词</strong>
          <button type="button" onClick={() => modal.current?.close()}>
            取消
          </button>
        </header>
        <textarea
          className={styles.select}
          rows={12}
          aria-label="放大提示词"
          value={text}
          disabled={locked}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          className={styles.primaryButton}
          type="button"
          disabled={locked}
          onClick={() => {
            changeDraft(text)
            modal.current?.close()
          }}
        >
          确认编辑
        </button>
      </dialog>
    </>
  )
}
