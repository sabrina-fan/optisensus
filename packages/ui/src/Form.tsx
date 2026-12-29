'use client'

import { useId, type ComponentPropsWithRef, type ReactNode } from 'react'
import { usePendingActions } from './usePendingActions.ts'

type FieldProps = {
  label: string
  testId?: string | undefined
  hint?: ReactNode
  error?: string | undefined
  onChange?: ((value: string) => void) | undefined
}
type Control<T extends 'input' | 'select' | 'textarea'> = FieldProps &
  Omit<ComponentPropsWithRef<T>, 'onChange'>
export type TextFieldProps = Control<'input'>
export type SelectFieldProps = Control<'select'>
export type TextAreaFieldProps = Control<'textarea'>

function Field({
  label,
  hint,
  error,
  id,
  descriptionId,
  children,
}: Pick<FieldProps, 'label' | 'hint' | 'error'> & {
  id: string
  descriptionId: string
  children: ReactNode
}) {
  return (
    <div className="os-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {(error || hint) && (
        <span id={descriptionId} className="os-field-note" role={error ? 'alert' : undefined}>
          {error || hint}
        </span>
      )}
    </div>
  )
}

function useControl<T extends 'input' | 'select' | 'textarea'>(props: Control<T>) {
  const uid = useId()
  const { label, hint, error, testId, onChange, ...native } = props
  const id = props.id ?? uid
  const descriptionId = uid + '-note'
  const description = [props['aria-describedby'], (error || hint) && descriptionId].filter(Boolean).join(' ')
  const field = { label, hint, error, id, descriptionId }
  const control = {
    ...native,
    id,
    className: ['os-input', props.className].filter(Boolean).join(' '),
    'data-testid': testId,
    'aria-describedby': description || undefined,
    'aria-invalid': error ? true : props['aria-invalid'],
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      onChange?.(event.currentTarget.value),
  }
  return { field, control }
}

export function TextField(props: TextFieldProps) {
  const { field, control } = useControl<'input'>(props)
  return (
    <Field {...field}>
      <input type="text" {...control} />
    </Field>
  )
}
export function SelectField(props: SelectFieldProps) {
  const { field, control } = useControl<'select'>(props)
  return (
    <Field {...field}>
      <select {...control} />
    </Field>
  )
}
export function TextAreaField(props: TextAreaFieldProps) {
  const { field, control } = useControl<'textarea'>(props)
  return (
    <Field {...field}>
      <textarea rows={4} {...control} />
    </Field>
  )
}

export type FormMessageKind = 'error' | 'success' | 'info'
export type FormMessageProps = Omit<ComponentPropsWithRef<'div'>, 'children' | 'role'> & {
  kind: FormMessageKind
  testId: string
  children: ReactNode
}

export function FormMessage({ kind, testId, children, className, ...props }: FormMessageProps) {
  const kindClass = kind === 'error' ? 'form-error' : kind === 'success' ? 'form-success' : 'form-info'
  return (
    <div
      {...props}
      className={['os-form-message', `os-form-message--${kind}`, kindClass, className]
        .filter(Boolean)
        .join(' ')}
      role={kind === 'error' ? 'alert' : 'status'}
      data-testid={testId}
      data-tone={kind}
    >
      {children}
    </div>
  )
}

export type ActionButtonProps = Omit<ComponentPropsWithRef<'button'>, 'onClick' | 'children' | 'type'> & {
  label: string
  busy?: boolean | undefined
  busyLabel?: string | undefined
  testId?: string | undefined
  type?: 'button' | 'submit' | undefined
  variant?: 'primary' | 'secondary' | 'ghost' | undefined
  size?: 'small' | undefined
  onClick?: (() => void | Promise<void>) | undefined
  fullWidth?: boolean | undefined
}

function actionButtonClass(
  variant: NonNullable<ActionButtonProps['variant']>,
  size: ActionButtonProps['size'],
  fullWidth: boolean,
  className: string | undefined,
): string {
  const sizeClass = size === 'small' ? 'os-button--small' : ''
  const widthClass = fullWidth ? 'os-button--full' : ''
  return ['os-button', `os-button--${variant}`, sizeClass, widthClass, className ?? '']
    .filter(Boolean)
    .join(' ')
}

function actionButtonLabel(label: string, busy: boolean, busyLabel: string | undefined): string {
  if (!busy) return label
  return busyLabel ?? `${label}…`
}

export function ActionButton({
  label,
  busy: externalBusy = false,
  busyLabel,
  testId,
  type = 'button',
  variant = 'primary',
  size,
  className,
  onClick,
  disabled = false,
  fullWidth = false,
  ...props
}: ActionButtonProps) {
  const { pending, run } = usePendingActions()
  const busy = externalBusy || pending.size > 0
  function activate() {
    if (busy || disabled) return
    void run('action', () => onClick?.())
  }
  return (
    <button
      {...props}
      type={type}
      className={actionButtonClass(variant, size, fullWidth, className)}
      onClick={onClick ? activate : undefined}
      disabled={disabled || busy}
      aria-busy={busy ? true : undefined}
      data-testid={testId}
    >
      {actionButtonLabel(label, busy, busyLabel)}
    </button>
  )
}
