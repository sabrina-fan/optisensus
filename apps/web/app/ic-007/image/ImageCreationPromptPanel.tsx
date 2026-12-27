'use client'

import { PromptPicker } from '../../workbench/prompts/PromptPicker.tsx'
import { CameraFields } from '../../ic-004/panorama-lab/CameraFields.tsx'
import type { ImageCreationController } from './use-image-creation-workspace.ts'
import styles from './ImageCreation.module.css'

export function ImageCreationPromptPanel({ controller }: { controller: ImageCreationController }) {
  const disabled = !controller.canWrite || controller.busy
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <h2>提示词</h2>
        <span className={styles.toolbarTag}>随请求保留</span>
      </div>
      <label className={styles.fieldLabel} htmlFor="image-prompt">
        生图提示词
      </label>
      <PromptPicker
        key={JSON.stringify([controller.workspaceId, controller.projectId])}
        workspaceId={controller.workspaceId}
        disabled={disabled}
        onSelect={(prompt) => controller.updateDraft({ prompt })}
      />
      <textarea
        id="image-prompt"
        className={styles.textarea}
        data-testid="image-prompt-input"
        rows={4}
        value={controller.draft.prompt}
        onChange={(event) => controller.updateDraft({ prompt: event.target.value })}
        placeholder="描述画面主体、风格、构图、光线和用途"
        disabled={disabled}
      />
      <p className={styles.fieldHint}>
        提示词按模型声明的字符串参数 prompt 传入，并与参考图、比例和数量一同写入任务快照。
      </p>
      <label>
        <input
          type="checkbox"
          disabled={disabled}
          checked={controller.draft.panorama ?? false}
          onChange={(event) => controller.updateDraft({ panorama: event.target.checked })}
        />{' '}
        720度球形全景
      </label>
      {controller.draft.panorama ? (
        <p className={styles.fieldHint}>
          全景{controller.draft.references.length ? '图生图' : '文生图'} · 固定 2:1，自动附加全景要求
        </p>
      ) : (
        <CameraFields
          disabled={disabled}
          value={controller.draft.camera}
          onChange={(camera) => controller.updateDraft({ camera })}
        />
      )}
    </section>
  )
}
