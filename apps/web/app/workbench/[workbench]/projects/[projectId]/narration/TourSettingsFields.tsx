'use client'

import type { NarrationForm } from '../../../../../../lib/narration-form.ts'
import {
  tourProductOptions,
  tourStyleOptions,
  tourThemeOptions,
  type TourOption,
} from '../../../../../../lib/narration-tour-form.ts'
import type { TourCatalog, TourSettingsField } from '../../../../../../lib/narration-tour-types.ts'
import styles from './narration.module.css'

type ChangeTourField = (field: TourSettingsField, value: string | boolean) => void

type SettingsSelectProps = {
  label: string
  testId: string
  value: string
  options: readonly TourOption[]
  disabled: boolean
  onChange: (value: string) => void
}

function SettingsSelect({ label, testId, value, options, disabled, onChange }: SettingsSelectProps) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <select
        className={styles.select}
        data-testid={testId}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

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
    <div className={styles.formGrid}>
      <div className={styles.twoColumns}>
        <SettingsSelect
          label="主题场景"
          testId="tour-theme"
          value={settings.theme}
          options={tourThemeOptions(catalog)}
          disabled={disabled}
          onChange={change('theme')}
        />
        <SettingsSelect
          label="视觉风格"
          testId="tour-style"
          value={settings.style}
          options={tourStyleOptions(catalog, settings.theme)}
          disabled={disabled}
          onChange={change('style')}
        />
      </div>
      <div className={styles.twoColumns}>
        <SettingsSelect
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
        <SettingsSelect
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
    <div className={styles.formGrid}>
      <div className={styles.twoColumns}>
        <SettingsSelect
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
        <SettingsSelect
          label="产品类型"
          testId="tour-product"
          value={settings.product}
          options={tourProductOptions(catalog)}
          disabled={disabled}
          onChange={change('product')}
        />
      </div>
      <div className={styles.twoColumns}>
        <SettingsSelect
          label="镜头节奏"
          testId="tour-rhythm"
          value={settings.rhythm}
          options={[
            { value: 'auto', label: '自动' },
            { value: 'long', label: '偏长镜头' },
            { value: 'short', label: '偏短镜头' },
          ]}
          disabled={disabled}
          onChange={change('rhythm')}
        />
        <SettingsSelect
          label="镜头密度"
          testId="tour-shot-pacing"
          value={settings.shot_pacing}
          options={[
            { value: 'adaptive', label: '自适应节奏' },
            { value: 'continuous', label: '连续长镜' },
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
    <div className={styles.formGrid}>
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

function StyleSummary({
  form,
  catalog,
  catalogError,
}: {
  form: NarrationForm
  catalog: TourCatalog | null
  catalogError: string | null
}) {
  const theme = catalog?.themes[form.tourSettings.theme]
  const style = theme?.styles.find((item) => item.id === form.tourSettings.style)
  return (
    <>
      {theme && style ? (
        <p className={styles.metaText} data-testid="tour-style-summary">
          {theme.title} · {style.title}：{style.description}
        </p>
      ) : (
        <p className={styles.metaText} data-testid="tour-style-summary">
          按主题、风格、区域、动线、动作与环境声编排场景带看路线。
        </p>
      )}
      {catalogError ? (
        <p className={styles.noticeError} data-testid="tour-catalog-error">
          场景目录加载失败：{catalogError}
        </p>
      ) : null}
    </>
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
  return (
    <div className={styles.sectionBlock} data-testid="tour-settings-panel">
      <div className={styles.subHead}>
        <h3>场景带看设置</h3>
        <span className={styles.badge}>场景带看</span>
      </div>
      <StyleSummary form={form} catalog={catalog} catalogError={catalogError} />
      <StyleFields {...props} />
      <PlanOptionFields {...props} />
      <SettingsTextFields {...props} />
    </div>
  )
}
