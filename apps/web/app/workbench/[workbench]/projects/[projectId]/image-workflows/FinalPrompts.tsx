import type { ImageWorkflowController } from './image-workflow-state.ts'
import styles from './image-workflows.module.css'

export function FinalPrompts({ wf }: { wf: ImageWorkflowController }) {
  const preview = wf.state.retry?.reviewed ?? wf.preview
  if (wf.checking)
    return (
      <span role="status" className={styles.panelNote}>
        正在检查提示词…
      </span>
    )
  if (!preview) return wf.previewError ? <p role="alert">{wf.previewError}</p> : null
  const label = preview.acceptsPrompt ? '最终提示词' : '提示词来源'
  return (
    <section className={styles.finalPrompts} aria-label={label} aria-live="polite">
      <strong>
        {label} · {preview.prompts.length} 张
      </strong>
      {preview.changed && <p role="alert">提示词或模型已变化，请核对后再次确认。</p>}
      {preview.prompts.map((prompt, index) => (
        <div key={index} className={styles.promptBlock}>
          {preview.prompts.length > 1 && <span className={styles.miniLabel}>第 {index + 1} 张</span>}
          <span className={styles.designPreview}>{prompt}</span>
        </div>
      ))}
      <span className={styles.panelNote}>
        {preview.acceptsPrompt
          ? '以上内容将发送给图片模型。预览不消耗额度。'
          : '当前模型不接收提示词，以上仅用于核对模板来源。预览不消耗额度。'}
      </span>
    </section>
  )
}
