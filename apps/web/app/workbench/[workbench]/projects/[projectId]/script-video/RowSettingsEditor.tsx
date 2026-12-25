'use client'

import { effectiveTitle, rowSettingAt } from '../../../../../../lib/script-video-model.ts'
import type { ScriptRow, ScriptRowSetting } from '../../../../../../lib/script-video-types.ts'
import detailStyles from './script-video-detail.module.css'
import styles from './script-video.module.css'

function RowTitleInput({
  row,
  setting,
  disabled,
  onChange,
}: {
  row: ScriptRow
  setting: ScriptRowSetting
  disabled: boolean
  onChange: (changes: ScriptRowSetting) => void
}) {
  return (
    <label className={styles.field}>
      <span className={styles.label}>标题</span>
      <input
        className={styles.input}
        data-testid="script-video-row-title"
        data-item-key={row.itemKey}
        value={effectiveTitle(row, setting)}
        disabled={disabled}
        maxLength={30}
        onChange={(event) => onChange({ title: event.target.value })}
      />
    </label>
  )
}

function RowSettingInputs({
  row,
  setting,
  ratio,
  seconds,
  disabled,
  onChange,
}: {
  row: ScriptRow
  setting: ScriptRowSetting
  ratio: '9:16' | '16:9'
  seconds: number
  disabled: boolean
  onChange: (changes: ScriptRowSetting) => void
}) {
  return (
    <div className={detailStyles.rowFields}>
      <RowTitleInput row={row} setting={setting} disabled={disabled} onChange={onChange} />
      <label className={styles.field}>
        <span className={styles.label}>画面比例</span>
        <select
          className={styles.select}
          data-testid="script-video-row-ratio"
          data-item-key={row.itemKey}
          value={ratio}
          disabled={disabled}
          onChange={(event) => onChange({ ratio: event.target.value as '9:16' | '16:9' })}
        >
          <option value="9:16">竖屏 9:16</option>
          <option value="16:9">横屏 16:9</option>
        </select>
      </label>
      <label className={styles.field}>
        <span className={styles.label}>时长（秒）</span>
        <input
          className={styles.input}
          data-testid="script-video-row-seconds"
          data-item-key={row.itemKey}
          type="number"
          min={4}
          max={30}
          step={1}
          value={String(seconds)}
          disabled={disabled}
          onChange={(event) => onChange({ seconds: Number(event.target.value) })}
        />
      </label>
    </div>
  )
}

function RowSetting({
  row,
  setting,
  disabled,
  onChange,
}: {
  row: ScriptRow
  setting: ScriptRowSetting
  disabled: boolean
  onChange: (changes: ScriptRowSetting) => void
}) {
  const ratio = setting.ratio ?? row.ratio
  const seconds = setting.seconds ?? row.seconds
  return (
    <div
      className={detailStyles.rowSetting}
      data-testid="script-video-row-setting"
      data-item-key={row.itemKey}
      data-row-index={row.index}
    >
      <div className={detailStyles.rowSettingHead}>
        <strong>文案 {row.itemKey}</strong>
        <span className={styles.small}>{row.spoken} 字 · 原文案</span>
      </div>
      <p className={detailStyles.rowText}>{row.text}</p>
      <RowSettingInputs
        row={row}
        setting={setting}
        ratio={ratio}
        seconds={seconds}
        disabled={disabled}
        onChange={onChange}
      />
      {row.warning ? (
        <p
          className={detailStyles.warningItem}
          data-testid="script-video-row-warning"
          data-item-key={row.itemKey}
        >
          {row.warning}
        </p>
      ) : null}
    </div>
  )
}

export function RowSettingsEditor({
  rows,
  rowSettings,
  disabled,
  onChange,
}: {
  rows: readonly ScriptRow[]
  rowSettings: readonly ScriptRowSetting[]
  disabled: boolean
  onChange: (index: number, changes: ScriptRowSetting) => void
}) {
  return (
    <div className={detailStyles.rowSettings} data-testid="script-video-row-settings">
      <h3>逐条文案设置</h3>
      {rows.map((row) => (
        <RowSetting
          key={row.itemKey}
          row={row}
          setting={rowSettingAt(rowSettings, row.index)}
          disabled={disabled}
          onChange={(changes) => onChange(row.index, changes)}
        />
      ))}
    </div>
  )
}
