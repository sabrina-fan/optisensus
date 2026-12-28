'use client'
import { useFormStatus } from 'react-dom'
export function Submit({ label, warning }: { label: string; warning?: string }) {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      className="os-button os-button--secondary"
      disabled={pending}
      onClick={(event) => {
        if (warning && !window.confirm(warning)) event.preventDefault()
      }}
    >
      {pending ? '正在提交…' : label}
    </button>
  )
}
