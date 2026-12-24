'use client'

import type { ReactNode } from 'react'

export type TextFieldProps = {
  label: string
  testId: string
  type: 'email' | 'password' | 'text'
  value: string
  onChange: (value: string) => void
  autoComplete: string
  required?: boolean | undefined
  disabled?: boolean | undefined
}

export function TextField({
  label,
  testId,
  type,
  value,
  onChange,
  autoComplete,
  required = true,
  disabled = false,
}: TextFieldProps) {
  return (
    <label className="os-field">
      <span>{label}</span>
      <input
        className="os-input"
        data-testid={testId}
        type={type}
        autoComplete={autoComplete}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        disabled={disabled}
      />
    </label>
  )
}

export type FormMessageProps = {
  kind: 'error' | 'success'
  testId: string
  children: ReactNode
}

export function FormMessage({ kind, testId, children }: FormMessageProps) {
  const kindClass = kind === 'error' ? 'form-error' : 'form-success'
  return (
    <div
      className={`os-form-message os-form-message--${kind} ${kindClass}`}
      role={kind === 'error' ? 'alert' : 'status'}
      data-testid={testId}
    >
      {children}
    </div>
  )
}

export type ActionButtonProps = {
  label: string
  busy?: boolean | undefined
  busyLabel?: string | undefined
  testId?: string | undefined
  type?: 'button' | 'submit' | undefined
  variant?: 'primary' | 'secondary' | 'ghost' | undefined
  className?: string | undefined
  onClick?: (() => void) | undefined
  disabled?: boolean | undefined
  fullWidth?: boolean | undefined
}

function actionButtonClass(
  variant: NonNullable<ActionButtonProps['variant']>,
  fullWidth: boolean,
  className: string | undefined,
): string {
  const widthClass = fullWidth ? 'os-button--full' : ''
  return ['os-button', `os-button--${variant}`, widthClass, className ?? ''].filter(Boolean).join(' ')
}

function actionButtonLabel(label: string, busy: boolean, busyLabel: string | undefined): string {
  if (!busy) return label
  return busyLabel ?? `${label}…`
}

export function ActionButton({
  label,
  busy = false,
  busyLabel,
  testId,
  type = 'button',
  variant = 'primary',
  className,
  onClick,
  disabled = false,
  fullWidth = false,
}: ActionButtonProps) {
  return (
    <button
      type={type}
      className={actionButtonClass(variant, fullWidth, className)}
      onClick={onClick}
      disabled={disabled || busy}
      aria-busy={busy ? true : undefined}
      data-testid={testId}
    >
      {actionButtonLabel(label, busy, busyLabel)}
    </button>
  )
}
