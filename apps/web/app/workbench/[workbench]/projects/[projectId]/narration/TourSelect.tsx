import type { TourOption } from '../../../../../../lib/narration-tour-form.ts'
import ui from './tour-layout.module.css'
type SettingsSelectProps = {
  label: string
  testId: string
  value: string
  options: readonly TourOption[]
  disabledOption?: string | undefined
  invalid?: boolean
  disabled: boolean
  onChange: (value: string) => void
}

export function TourSelect({
  disabledOption,
  invalid,
  label,
  testId,
  value,
  options,
  disabled,
  onChange,
}: SettingsSelectProps) {
  return (
    <label className={ui.choice}>
      <span>{label}</span>
      <select
        aria-invalid={invalid}
        aria-describedby={invalid ? testId + '-error' : undefined}
        className={ui.menu}
        data-testid={testId}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map(({ value: id, label: text }) => (
          <option key={id} value={id} disabled={disabledOption === id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
}

export function TourChoice({ label, testId, value, options, disabled, onChange }: SettingsSelectProps) {
  return (
    <fieldset className={ui.switches} disabled={disabled} data-testid={testId}>
      <legend>{label}</legend>
      {options.map((option) => (
        <label key={option.value}>
          <input
            type="radio"
            name={testId}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
          />
          <span>{option.label}</span>
        </label>
      ))}
    </fieldset>
  )
}
