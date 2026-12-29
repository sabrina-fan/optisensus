import type { CSSProperties } from 'react'
import type { PopostSpec } from '../../../../../../lib/popost-types.ts'
import styles from './popost.module.css'

export function SceneProof({
  example,
  spec,
  index,
  select,
}: {
  example: boolean
  spec: PopostSpec
  index: number
  select: (index: number) => void
}) {
  const scene = spec.scenes[index]
  if (!scene) return null
  const ratio = spec.width > 0 && spec.height > 0 ? spec.width / spec.height : 1
  const sheetStyle = { '--ratio': ratio } as CSSProperties
  return (
    <section className={styles.proof} aria-label="分镜草稿预览">
      <div className={styles.sceneHead}>
        <strong>
          {spec.format === 'graphic' ? '图文' : '分镜'}
          {example ? '只读示例' : '草稿'} · {spec.width} × {spec.height}
        </strong>
        <span>
          {scene.seconds} 秒 · {spec.style === 'signal' ? '硬切' : '叠化'}
        </span>
      </div>
      <div className={styles.stage}>
        <div className={styles.sheet} tabIndex={0} style={sheetStyle}>
          <div className={styles.folio}>
            {String(index + 1).padStart(2, '0')} / {String(spec.scenes.length).padStart(2, '0')}
          </div>
          <div className={styles.copy} key={index}>
            <strong>{scene.heading || '未命名镜头'}</strong>
            <p>{scene.body}</p>
          </div>
        </div>
      </div>
      <div className={styles.sceneHead}>
        <button
          type="button"
          className={styles.smallButton}
          disabled={index === 0}
          onClick={() => select(index - 1)}
        >
          上一镜
        </button>
        <span className={styles.small}>{scene.visualVersionId ? '已选画面 · ' : ''}仅预览文字</span>
        <button
          type="button"
          className={styles.smallButton}
          disabled={index === spec.scenes.length - 1}
          onClick={() => select(index + 1)}
        >
          下一镜
        </button>
      </div>
    </section>
  )
}
