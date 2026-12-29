'use client'

import type { ReferenceLayoutOption } from '../../../../../../lib/reference-proposal-types.ts'
import styles from './reference.module.css'

function LayoutCard({
  layout,
  busy,
  canWrite,
  onUse,
}: {
  layout: ReferenceLayoutOption
  busy: string | null
  canWrite: boolean
  onUse: (layoutKey: string) => void
}) {
  return (
    <article
      className={styles.layoutCard}
      data-testid="reference-layout-card"
      data-layout-key={layout.key}
      data-layout-family={layout.family}
      data-layout-name={layout.name}
    >
      <div className={styles.swatches} aria-hidden="true">
        {layout.palette.map((color) => (
          <span key={color} className={styles.swatch} style={{ backgroundColor: color }} />
        ))}
      </div>
      <div>
        <h3>{layout.name}</h3>
        <p className={styles.note}>{layout.description}</p>
      </div>
      <details>
        <summary>字体与动效</summary>
        <dl className={styles.facts}>
          <div>
            <dt>字体</dt>
            <dd>{layout.typography}</dd>
          </div>
          <div>
            <dt>动效</dt>
            <dd>{layout.motionNotes.join('；')}</dd>
          </div>
        </dl>
      </details>
      {canWrite && (
        <div className={styles.actions}>
          <button
            type="button"
            className="os-button os-button--primary"
            data-testid="reference-layout-use"
            data-layout-key={layout.key}
            disabled={!canWrite || busy !== null}
            onClick={() => onUse(layout.key)}
          >
            使用此排版
          </button>
        </div>
      )}
    </article>
  )
}

export function ReferenceLayoutPanel({
  layouts,
  busy,
  canWrite,
  onUse,
}: {
  layouts: ReferenceLayoutOption[]
  busy: string | null
  canWrite: boolean
  onUse: (layoutKey: string) => void
}) {
  return (
    <section className={styles.panel} data-testid="reference-layout-panel">
      <div className={styles.panelHead}>
        <div>
          <h2>多套排版</h2>
          {canWrite && <p className={styles.note}>选择排版生成提案，不调用模型。</p>}
        </div>
        <span className={styles.badge}>{layouts.length} 套排版</span>
      </div>
      <div className={styles.layoutGrid}>
        {layouts.map((layout) => (
          <LayoutCard key={layout.key} layout={layout} busy={busy} canWrite={canWrite} onUse={onUse} />
        ))}
      </div>
    </section>
  )
}
