'use client'

import type { ImageCreationController } from './use-image-creation-workspace.ts'
import styles from './ImageCreation.module.css'

function generateLabel(controller: ImageCreationController): string {
  if (controller.action.state === 'working') return '生成中…'
  if (controller.upload.state === 'uploading') return '上传参考图中…'
  return '开始生成'
}

function generateDisabled(controller: ImageCreationController): boolean {
  return (
    !controller.canWrite ||
    controller.busy ||
    !controller.hydrated ||
    controller.projectsLoading ||
    controller.capabilitiesLoading ||
    controller.assetsLoading ||
    controller.projectId === ''
  )
}

export function ImageCreationActionPanel({ controller }: { controller: ImageCreationController }) {
  const { action } = controller
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <h2>派发与预检</h2>
        <span className={styles.toolbarTag}>统一模型网关</span>
      </div>
      <p className={styles.fieldHint}>
        提示词、参考图、比例和数量随每次请求保留；非法数量、缺失提示词或不属于当前项目的参考图会在派发前拦截。
      </p>
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="image-generate-button"
        onClick={controller.handleGenerate}
        disabled={generateDisabled(controller)}
      >
        {generateLabel(controller)}
      </button>
      <div
        className={styles.statusBanner}
        data-testid="image-creation-status"
        data-state={action.state}
        data-code={action.code}
      >
        {action.message || '填写提示词、模型、比例、数量与参考图后开始生成'}
      </div>
    </section>
  )
}
