'use client'

import {
  APERTURES,
  CAMERA_PROFILES,
  FOCAL_LENGTHS,
  LENS_PROFILES,
  defaultCameraControl,
  type CameraControl,
} from '../../../lib/camera/camera-control.ts'
import styles from './CameraFields.module.css'

type Props = {
  value: CameraControl | undefined
  disabled: boolean
  onChange: (value: CameraControl) => void
}

const fields = [
  { key: 'camera', label: '机身', options: CAMERA_PROFILES },
  { key: 'lens', label: '镜头', options: LENS_PROFILES },
  { key: 'focalLength', label: '焦距', options: FOCAL_LENGTHS.map((id) => ({ id, label: id + ' mm' })) },
  { key: 'aperture', label: '光圈', options: APERTURES.map((id) => ({ id, label: 'f/' + id })) },
] as const

export function CameraFields({ value = defaultCameraControl(), disabled, onChange }: Props) {
  return (
    <fieldset disabled={disabled} className={styles.fields}>
      <label>
        <input
          type="checkbox"
          checked={value.enabled}
          onChange={(event) => onChange({ ...value, enabled: event.target.checked })}
        />{' '}
        启用镜头附词
      </label>
      {value.enabled && (
        <div className={styles.grid}>
          {fields.map(({ key, label, options }) => (
            <label key={key}>
              {label}
              <select
                value={value[key]}
                onChange={(event) => {
                  const option = options[event.target.selectedIndex]
                  if (option) onChange({ ...value, [key]: option.id })
                }}
              >
                {options.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  )
}
