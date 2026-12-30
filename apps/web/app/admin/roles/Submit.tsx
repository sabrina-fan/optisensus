'use client'
import { useFormStatus } from 'react-dom'
export function Submit({
  label,
  warning,
  disabled,
}: {
  label: string
  warning?: string
  disabled?: boolean
}) {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      className="os-button os-button--secondary"
      disabled={pending || disabled}
      onClick={(event) => {
        if (warning && !window.confirm(warning)) event.preventDefault()
      }}
    >
      {pending ? '正在提交…' : label}
    </button>
  )
}
