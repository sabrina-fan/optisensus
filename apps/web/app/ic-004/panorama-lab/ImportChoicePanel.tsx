'use client'

import type { ImageInspection } from './image-inspection.ts'
import type { ImportedNode, ImportedNodeType } from './import-model.ts'
import { useImportChoice } from './use-import-choice.ts'
import styles from './PanoramaLab.module.css'

function PendingChoice(props: { pending: ImageInspection; onChoose: (type: ImportedNodeType) => void }) {
  const pending = props.pending
  return (
    <div className={styles.choiceBox} data-testid="import-choice">
      <div className={styles.choiceTitle}>
        <strong>{pending.name}</strong> · {pending.width}×{pending.height} · 2:1 全景比例
      </div>
      <div className={styles.choiceActions}>
        <button
          type="button"
          className={styles.primaryButton}
          data-testid="import-as-panorama"
          onClick={() => props.onChoose('panorama')}
        >
          作为全景图导入（340×170）
        </button>
        <button
          type="button"
          className={styles.button}
          data-testid="import-as-image"
          onClick={() => props.onChoose('image')}
        >
          作为普通图片导入（240×120）
        </button>
      </div>
    </div>
  )
}

function ImportedNodeList(props: { nodes: readonly ImportedNode[] }) {
  return (
    <ol className={styles.importedList} data-testid="imported-list">
      {props.nodes.map((node) => (
        <li
          key={node.id}
          className={styles.importedItem}
          data-testid={`imported-item-${node.id}`}
          data-type={node.type}
          data-width={node.width}
          data-height={node.height}
          data-projection={node.projection}
        >
          <span className={styles.badge}>
            {node.type === 'panorama' ? '全景图 panorama' : '普通图片 image'}
          </span>
          <span className={styles.importedName}>{node.name}</span>
          <span className={styles.muted}>
            {node.width}×{node.height}
          </span>
          {node.projection !== '' ? <code className={styles.code}>{node.projection}</code> : null}
        </li>
      ))}
    </ol>
  )
}

export function ImportChoicePanel() {
  const { pending, nodes, feedback, handleFile, handleChoose } = useImportChoice()
  return (
    <section className={styles.panel} data-testid="import-choice-panel">
      <div className={styles.panelHeader}>
        <div>
          <p className={styles.step}>STEP 03 · IMPORT CHOICE</p>
          <h2 className={styles.panelTitle}>2:1 图像导入与节点类型选择</h2>
        </div>
        <span className={styles.pill}>全景节点 340×170 · equirectangular</span>
      </div>
      <p className={styles.panelHint}>
        读取本机合成图像尺寸（不使用外网或对象存储）；2:1 图像提供“作为全景图导入”与
        “作为普通图片导入”两种选择，全景节点写入 panoramaProjection=equirectangular。
      </p>
      <div className={styles.importRow}>
        <label className={styles.fileLabel}>
          <span>选择本机图像</span>
          <input
            className={styles.fileInput}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            data-testid="import-file"
            onChange={(event) => {
              void handleFile(event)
            }}
          />
        </label>
        <span className={styles.muted}>仅在本机浏览器读取尺寸与比例，不上传文件</span>
      </div>
      <p className={styles.status} data-testid="import-file-summary" data-state={feedback.state}>
        {feedback.text}
      </p>
      {pending === null ? null : <PendingChoice pending={pending} onChoose={handleChoose} />}
      <ImportedNodeList nodes={nodes} />
    </section>
  )
}
