'use client'

import { ParameterFields } from '../../../../settings/models/ModelMemberFields.tsx'
import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import type { NarrationForm } from '../../../../../../lib/narration-form.ts'
import { modelAuthorizationText, modelStatusText } from '../../../../../../lib/narration-format.ts'
import styles from './narration.module.css'

type FieldChange = (field: keyof NarrationForm, value: string) => void

function SelectedModelInfo({ model }: { model: ModelCapability }) {
  return (
    <>
      <p className={styles.selectedLine} data-testid="narration-selected-model">
        当前模型：{model.displayName}（<code>{model.profileKey}</code>）· 配置 v{model.configVersion} ·{' '}
        {model.provider} / {model.modelId} · {modelStatusText(model)} · 授权
        {modelAuthorizationText(model.authorization)}
        {model.provider === 'jimeng' && ' · 本机即梦单机通道，非高可用。供应商不支持撤销，提交后不可取消。'}
      </p>
      {!model.available ? (
        <p className={styles.noticeError} data-testid="narration-selected-model-warning">
          {modelStatusText(model)}，仍可保存草稿，但不能发起生成。
        </p>
      ) : null}
    </>
  )
}

export function NarrationModelFields({
  models,
  form,
  selected,
  missingModel,
  disabled,
  onFieldChange,
  onParameterChange,
}: {
  models: readonly ModelCapability[]
  form: NarrationForm
  selected: ModelCapability | undefined
  missingModel: boolean
  disabled: boolean
  onFieldChange: FieldChange
  onParameterChange: (name: string, value: string | boolean) => void
}) {
  return (
    <div className={styles.sectionBlock}>
      <label className={styles.field}>
        <span>视频生成模型</span>
        <select
          className={styles.select}
          data-testid="narration-model-select"
          value={form.modelProfileKey}
          disabled={disabled}
          onChange={(event) => onFieldChange('modelProfileKey', event.target.value)}
        >
          <option value="">不使用模型（仅保存草稿）</option>
          {missingModel ? (
            <option value={form.modelProfileKey}>{form.modelProfileKey}（平台当前不可见）</option>
          ) : null}
          {models.map((model) => (
            <option
              key={model.profileKey}
              value={model.profileKey}
              disabled={model.provider === 'jimeng' && !model.available}
            >
              {model.displayName}（{model.profileKey}）· {modelStatusText(model)}
            </option>
          ))}
        </select>
      </label>
      {selected ? <SelectedModelInfo model={selected} /> : null}
      {missingModel ? (
        <p className={styles.noticeError} data-testid="narration-selected-model-warning">
          当前模型配置未在平台发布或不可用，保存时保留草稿中的原参数快照。
        </p>
      ) : null}
      {selected ? (
        <ParameterFields
          fields={selected.parameters}
          values={form.parameterValues}
          disabled={disabled}
          onChange={onParameterChange}
        />
      ) : (
        <p className={styles.metaText}>
          {missingModel ? '模型定义暂不可见，参数沿用草稿快照。' : '选择模型后可编辑该模型定义的参数。'}
        </p>
      )}
    </div>
  )
}
