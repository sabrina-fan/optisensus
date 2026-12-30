'use client'

import type { NarrationForm } from '../../../../../../lib/narration-form.ts'
import {
  tourProductOptions,
  tourStyleOptions,
  tourThemeOptions,
} from '../../../../../../lib/narration-tour-form.ts'
import type { TourCatalog, TourSettingsField } from '../../../../../../lib/narration-tour-types.ts'
import { useToolOpen } from './StudioTool.tsx'
import { TourChoice, TourSelect } from './TourSelect.tsx'
import ui from './tour-layout.module.css'
import styles from './narration.module.css'

type ChangeTourField = (field: TourSettingsField, value: string | boolean) => void

type SettingsFieldsProps = {
  form: NarrationForm
  catalog: TourCatalog | null
  disabled: boolean
  onTourFieldChange: ChangeTourField
}

function StyleFields({ form, catalog, disabled, onTourFieldChange }: SettingsFieldsProps) {
  const settings = form.tourSettings
  const change = (field: TourSettingsField) => (value: string) => onTourFieldChange(field, value)
  return (
    <div className={ui.group}>
      <div className={ui.pair}>
        <TourSelect
          label="主题场景"
          testId="tour-theme"
          value={settings.theme}
          options={tourThemeOptions(catalog)}
          disabled={disabled}
          onChange={(theme) => {
            onTourFieldChange('theme', theme)
            onTourFieldChange('style', 'natural')
            onTourFieldChange('route', 'theme')
          }}
        />
        <TourSelect
          label="视觉风格"
          testId="tour-style"
          value={settings.style}
          options={tourStyleOptions(catalog, settings.theme)}
          disabled={disabled}
          onChange={change('style')}
        />
      </div>
      <div className={ui.pair}>
        <TourSelect
          label="行程路线"
          testId="tour-route"
          value={settings.route}
          options={[
            { value: 'theme', label: '固定当前主题' },
            { value: 'auto', label: '按文案推荐行程' },
          ]}
          disabled={disabled}
          onChange={change('route')}
        />
        <TourChoice
          label="镜头动线"
          testId="tour-camera"
          value={settings.camera}
          options={[
            { value: 'follow', label: '跟随他拍' },
            { value: 'selfie', label: '手持自拍' },
          ]}
          disabled={disabled}
          onChange={change('camera')}
        />
      </div>
      <p className={styles.metaText} data-testid="tour-camera-hint">
        {settings.camera === 'selfie'
          ? '手持前置镜头，保持眼高平拍，随脚步轻微起伏。'
          : '他拍采用眼高平拍，人物居中，画面到膝盖附近，跟随脚步轻微移动。'}
        换主题后恢复自然风格，只在该主题内安排区域。
      </p>
    </div>
  )
}

function ExtrasField({ form, disabled, onTourFieldChange }: SettingsFieldsProps) {
  return (
    <label className={styles.field}>
      <span>画面背景人物</span>
      <span>
        <input
          data-testid="tour-extras"
          type="checkbox"
          checked={form.tourSettings.extras}
          disabled={disabled}
          onChange={(event) => onTourFieldChange('extras', event.target.checked)}
        />
        允许工作人员、顾客或路人自然出现在背景
      </span>
    </label>
  )
}

function PlanOptionFields({ form, catalog, disabled, onTourFieldChange }: SettingsFieldsProps) {
  const settings = form.tourSettings
  const change = (field: TourSettingsField) => (value: string) => onTourFieldChange(field, value)
  return (
    <div className={ui.group}>
      <div className={ui.pair}>
        <TourChoice
          label="服装策略"
          testId="tour-outfit-policy"
          value={settings.outfit_policy}
          options={[
            { value: 'base', label: '沿用原服装' },
            { value: 'occasional', label: '按场合换装' },
          ]}
          disabled={disabled}
          onChange={change('outfit_policy')}
        />
        <TourSelect
          label="产品类型"
          testId="tour-product"
          value={settings.product}
          options={tourProductOptions(catalog)}
          disabled={disabled}
          onChange={change('product')}
        />
      </div>
      <div className={ui.pair}>
        <TourChoice
          label="段内活动节奏"
          testId="tour-rhythm"
          value={settings.rhythm}
          options={[
            { value: 'auto', label: '自动' },
            { value: 'long', label: '舒缓' },
            { value: 'short', label: '活跃' },
          ]}
          disabled={disabled}
          onChange={change('rhythm')}
        />
        <TourSelect
          label="镜头密度"
          testId="tour-shot-pacing"
          value={settings.shot_pacing}
          options={[
            { value: 'adaptive', label: '自动规划 · 每分钟约 3 镜' },
            { value: 'continuous', label: '连续长镜 · 每段一镜' },
          ]}
          disabled={disabled}
          onChange={change('shot_pacing')}
        />
      </div>
      <ExtrasField form={form} catalog={catalog} disabled={disabled} onTourFieldChange={onTourFieldChange} />
    </div>
  )
}

function SettingsTextFields({ form, disabled, onTourFieldChange }: SettingsFieldsProps) {
  const settings = form.tourSettings
  return (
    <div className={ui.notes}>
      <label className={styles.field}>
        <span>产品说明</span>
        <textarea
          className={styles.textarea}
          data-testid="tour-product-details"
          rows={2}
          maxLength={1000}
          value={settings.product_details}
          disabled={disabled}
          onChange={(event) => onTourFieldChange('product_details', event.target.value)}
        />
      </label>
      <label className={styles.field}>
        <span>拍摄要求</span>
        <textarea
          className={styles.textarea}
          data-testid="tour-notes"
          rows={2}
          maxLength={1000}
          value={settings.notes}
          disabled={disabled}
          onChange={(event) => onTourFieldChange('notes', event.target.value)}
        />
      </label>
    </div>
  )
}

function StyleSummary({ form, catalog }: Pick<SettingsFieldsProps, 'form' | 'catalog'>) {
  const theme = catalog?.themes[form.tourSettings.theme]
  const style = theme?.styles.find((item) => item.id === form.tourSettings.style)
  return (
    <p className={styles.metaText} data-testid="tour-style-summary">
      {theme && style
        ? `${theme.title} · ${style.title}：${style.description}`
        : '按主题、风格、区域、动线、动作与环境声编排场景带看路线。'}
    </p>
  )
}

export function TourSettingsFields({
  form,
  catalog,
  catalogError,
  disabled,
  onTourFieldChange,
}: SettingsFieldsProps & { catalogError: string | null }) {
  const props = { form, catalog, disabled, onTourFieldChange }
  const drawer = useToolOpen('tour')
  return (
    <div className={ui.settings} data-testid="tour-settings-panel">
      <StyleFields {...props} />
      <details className={ui.summary} open={!drawer}>
        <summary>风格说明、服装与拍摄要求</summary>
        <StyleSummary form={form} catalog={catalog} />
        <p className={styles.metaText} data-testid="tour-available-areas">
          可选区域　{catalog?.themes[form.tourSettings.theme]?.areas.map((area) => area.title).join('、')}
        </p>
        <PlanOptionFields {...props} />
        <SettingsTextFields {...props} />
      </details>
      {catalogError && (
        <p className={styles.noticeError} role="alert" data-testid="tour-catalog-error">
          场景目录加载失败：{catalogError}
        </p>
      )}
    </div>
  )
}
