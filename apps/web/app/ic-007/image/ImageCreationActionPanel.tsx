'use client'

import { imageOrderPlan } from '../../../lib/image-order-plan.ts'
import { parseImageCount } from '../../../lib/image-creation-model.ts'
import type { ImageCreationController } from './use-image-creation-workspace.ts'
import styles from './ImageCreationEditor.module.css'

function generateLabel(controller: ImageCreationController): string {
  if (controller.action.state === 'working') return '生成中…'
  if (controller.upload.state === 'uploading') return '上传参考图中…'
  return '开始生成'
}

function generateDisabled(controller: ImageCreationController): boolean {
  return (
    controller.system.value === undefined ||
    !controller.canWrite ||
    controller.busy ||
    !controller.hydrated ||
    controller.projectsLoading ||
    controller.capabilitiesLoading ||
    controller.assetsLoading ||
    controller.projectId === ''
  )
}

export function ImageCreationActionPanel({
  controller,
  onShowReferences,
}: {
  controller: ImageCreationController
  onShowReferences: () => void
}) {
  const { action, draft, capabilities } = controller
  const limit = capabilities.find((p) => p.profileKey === draft.profileKey)?.imageLimit
  const plan = imageOrderPlan(parseImageCount(draft.countInput) ?? 0, limit)
  return (
    <section className={styles.panel}>
      <div className={styles.order}>
        <a className={styles.back} href="#references" onClick={onShowReferences}>
          参考图 · {draft.references.length}/8
        </a>
        {controller.tasks.length > 0 && (
          <a className={styles.back} href="#results">
            查看作品
          </a>
        )}
        {plan ? <span data-testid="image-order-summary">{plan.summary}</span> : null}
      </div>
      {controller.system.error ? <p role="alert">{controller.system.error}</p> : null}
      {controller.preview ? (
        <div>
          实际提交的提示词
          <p data-testid="image-wire-prompt" className={styles.snapshotPrompt}>
            {controller.preview}
          </p>
        </div>
      ) : null}
      {controller.splitPlan ? (
        <SplitPlan controller={controller} />
      ) : (
        <button
          type="button"
          className={styles.primaryButton}
          data-testid="image-generate-button"
          onClick={controller.handleGenerate}
          disabled={generateDisabled(controller)}
        >
          {generateLabel(controller)}
        </button>
      )}
      <div
        className={styles.statusBanner}
        role="status"
        data-testid="image-creation-status"
        data-state={action.state}
        data-code={action.code}
      >
        {action.message || '使用工作空间预算，按实际用量计费。'}
      </div>
    </section>
  )
}

function SplitPlan({ controller }: { controller: ImageCreationController }) {
  const plan = controller.splitPlan
  if (!plan) return null
  const { count, profileKey, aspectRatio, references } = plan.request
  return (
    <div className={styles.actionRow} data-testid="image-split-plan">
      <strong>
        确认用量 · {count} 张图片，{count} 次请求
      </strong>
      <p>
        {profileKey} / {plan.request.modelId} v{plan.version} · {aspectRatio} · 每笔 1 张 · 每笔使用{' '}
        {references.length} 张参考图
      </p>
      <p>
        已超过该模型的单笔上限。将按顺序逐笔计费，占用工作空间预算。费用以每笔用量回执为准，失败或结果不明时停止后续请求。
      </p>
      <button
        type="button"
        className={styles.primaryButton}
        disabled={generateDisabled(controller)}
        onClick={() => void controller.confirmSplit()}
      >
        确认分张生成
      </button>
      <button type="button" className={styles.button} onClick={controller.cancelSplit}>
        取消
      </button>
    </div>
  )
}
