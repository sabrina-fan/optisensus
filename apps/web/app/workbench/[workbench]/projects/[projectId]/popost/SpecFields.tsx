'use client'

import type { PopostSpec } from '../../../../../../lib/popost-types.ts'
import type { PopostWorkspaceController } from './use-popost-workspace.ts'
import styles from './popost.module.css'

type SpecController = Pick<PopostWorkspaceController, 'actions'>

function formatPatch(value: string): Partial<PopostSpec> {
  return value === 'graphic'
    ? { format: 'graphic', width: 1080, height: 1350 }
    : { format: 'video', width: 720, height: 1280 }
}

function sizePatch(name: 'width' | 'height', value: string): Partial<PopostSpec> {
  const parsed = Number(value)
  return { [name]: Number.isSafeInteger(parsed) ? parsed : 0 }
}

function textPatch(name: string, value: string): Partial<PopostSpec> {
  if (name === 'script') return { script: value.trim().length > 0 ? value : null }
  return { fontFamily: value }
}

function specPatch(name: string, value: string): Partial<PopostSpec> {
  if (name === 'width' || name === 'height') return sizePatch(name, value)
  if (name === 'script' || name === 'fontFamily') return textPatch(name, value)
  if (name === 'style') return { style: value === 'signal' ? 'signal' : 'dissolve' }
  return formatPatch(value)
}

function FormatStyleFields({
  controller,
  disabled,
  spec,
}: {
  controller: SpecController
  disabled: boolean
  spec: PopostSpec
}) {
  return (
    <>
      <label className={styles.field}>
        <span>格式</span>
        <select
          data-testid="popost-format-select"
          value={spec.format}
          disabled={disabled}
          onChange={(event) => controller.actions.updateSpec(specPatch('format', event.target.value))}
        >
          <option value="video">竖屏视频</option>
          <option value="graphic">图文页面</option>
        </select>
      </label>
      <label className={styles.field}>
        <span>转场样式</span>
        <select
          data-testid="popost-style-select"
          value={spec.style}
          disabled={disabled}
          onChange={(event) => controller.actions.updateSpec(specPatch('style', event.target.value))}
        >
          <option value="dissolve">叠化</option>
          <option value="signal">硬切</option>
        </select>
      </label>
    </>
  )
}

function LayoutFields({
  controller,
  disabled,
  spec,
}: {
  controller: SpecController
  disabled: boolean
  spec: PopostSpec
}) {
  return (
    <>
      <label className={styles.field}>
        <span>字体</span>
        <input
          data-testid="popost-font-input"
          value={spec.fontFamily}
          disabled={disabled}
          onChange={(event) => controller.actions.updateSpec(specPatch('fontFamily', event.target.value))}
        />
      </label>
      <div className={styles.pairRow}>
        <label className={styles.field}>
          <span>宽</span>
          <input
            data-testid="popost-width-input"
            type="number"
            value={spec.width}
            disabled={disabled}
            onChange={(event) => controller.actions.updateSpec(specPatch('width', event.target.value))}
          />
        </label>
        <label className={styles.field}>
          <span>高</span>
          <input
            data-testid="popost-height-input"
            type="number"
            value={spec.height}
            disabled={disabled}
            onChange={(event) => controller.actions.updateSpec(specPatch('height', event.target.value))}
          />
        </label>
      </div>
      <label className={styles.fieldWide}>
        <span>图文说明</span>
        <input
          data-testid="popost-script-input"
          value={spec.script ?? ''}
          disabled={disabled}
          onChange={(event) => controller.actions.updateSpec(specPatch('script', event.target.value))}
        />
      </label>
    </>
  )
}

export function SpecFields({
  controller,
  disabled,
}: {
  controller: PopostWorkspaceController
  disabled: boolean
}) {
  const spec = controller.state.draft.spec
  return (
    <div className={styles.fieldGrid}>
      <FormatStyleFields controller={controller} disabled={disabled} spec={spec} />
      <LayoutFields controller={controller} disabled={disabled} spec={spec} />
    </div>
  )
}
