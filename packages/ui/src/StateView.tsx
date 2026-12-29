'use client'

import { useState, type ReactNode } from 'react'
import { ActionButton } from './Form.tsx'

export type TechnicalDetailsProps = { summary?: string; children: ReactNode }
export function TechnicalDetails({ summary = '技术详情', children }: TechnicalDetailsProps) {
  const [expanded, setExpanded] = useState(false)
  return (
    <details className="os-technical" onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary>{summary}</summary>
      {expanded && <div>{children}</div>}
    </details>
  )
}

export type StateKind =
  | 'loading'
  | 'empty'
  | 'error'
  | 'forbidden'
  | 'session-expired'
  | 'offline-recovery'
  | 'in-progress'

export type StateAction = {
  label: string
  href?: string | undefined
  onClick?: (() => void) | undefined
  tone?: 'primary' | 'secondary' | 'ghost' | undefined
  busy?: boolean | undefined
  busyLabel?: string | undefined
  disabled?: boolean | undefined
  testId?: string | undefined
}

export type StateProgress = {
  value?: number | undefined
  max?: number | undefined
  label: string
}

export type StateViewProps = {
  kind: StateKind
  title: string
  description?: ReactNode
  eyebrow?: string | undefined
  actions?: readonly StateAction[] | undefined
  onRetry?: (() => void | Promise<void>) | undefined
  retryLabel?: string | undefined
  details?: ReactNode
  progress?: StateProgress | undefined
  testId?: string | undefined
  compact?: boolean | undefined
  headingLevel?: 1 | 2 | 3 | undefined
  className?: string | undefined
  children?: ReactNode
}

function busyState(kind: StateKind): boolean {
  return kind === 'loading' || kind === 'in-progress' || kind === 'offline-recovery'
}

function progressWidth(value: number, max: number): string {
  const safeMax = max > 0 ? max : 100
  const clamped = Math.min(Math.max(value, 0), safeMax)
  return `${Math.round((clamped / safeMax) * 100)}%`
}

function stateHeadingTag(level: 1 | 2 | 3): 'h1' | 'h2' | 'h3' {
  if (level === 1) return 'h1'
  return level === 2 ? 'h2' : 'h3'
}

function stateRole(kind: StateKind): 'alert' | 'status' | undefined {
  if (kind === 'error') return 'alert'
  return busyState(kind) ? 'status' : undefined
}

function stateClassName(kind: StateKind, compact: boolean, className: string | undefined): string {
  const compactClass = compact ? 'os-state--compact' : ''
  return ['os-state', `os-state--${kind}`, compactClass, className ?? ''].filter(Boolean).join(' ')
}

function StateSpinner({ kind }: { kind: StateKind }) {
  if (kind !== 'loading' && kind !== 'in-progress') return null
  return <span className="os-spinner" aria-hidden="true" data-testid="state-spinner" />
}

function IndeterminateProgress({ label }: { label: string }) {
  return (
    <div className="os-progress-track" role="progressbar" aria-label={label}>
      <span className="os-progress-bar os-progress-bar--indeterminate" />
    </div>
  )
}

function DeterminateProgress({ label, value, max }: { label: string; value: number; max: number }) {
  return (
    <div
      className="os-progress-track"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={`${value} / ${max}`}
    >
      <span className="os-progress-bar" style={{ width: progressWidth(value, max) }} />
    </div>
  )
}

function StateProgressView({ progress, title }: { progress?: StateProgress | undefined; title: string }) {
  const max = progress?.max ?? 100
  if (progress?.value === undefined) {
    return (
      <div className="os-progress">
        <IndeterminateProgress label={progress?.label ?? title} />
      </div>
    )
  }
  return (
    <div className="os-progress">
      <DeterminateProgress label={progress.label} value={progress.value} max={max} />
      <span className="os-progress-value">
        {progress.value} / {max}
      </span>
    </div>
  )
}

function actionContent(action: StateAction): string {
  if (!action.busy) return action.label
  return action.busyLabel ?? `${action.label}…`
}

function StateActionItem({ action }: { action: StateAction }) {
  const buttonClass = `os-button os-button--${action.tone ?? 'secondary'}`
  const content = actionContent(action)
  if (action.href) {
    return (
      <a
        className={buttonClass}
        href={action.disabled || action.busy ? undefined : action.href}
        aria-disabled={action.disabled || action.busy || undefined}
        data-testid={action.testId}
      >
        {content}
      </a>
    )
  }
  return (
    <ActionButton
      label={action.label}
      variant={action.tone ?? 'secondary'}
      onClick={action.onClick}
      disabled={action.disabled}
      busy={action.busy}
      busyLabel={action.busyLabel}
      testId={action.testId}
    />
  )
}

function StateActions({
  actions,
  onRetry,
  retryLabel = '重试',
  details,
}: Pick<StateViewProps, 'actions' | 'onRetry' | 'retryLabel' | 'details'>) {
  return (
    <>
      {actions?.length || onRetry ? (
        <div className="os-state-actions">
          {actions?.map((action, index) => (
            <StateActionItem key={action.label + '-' + index} action={action} />
          ))}
          {onRetry && <ActionButton variant="secondary" label={retryLabel} onClick={onRetry} />}
        </div>
      ) : null}
      {details != null && <TechnicalDetails>{details}</TechnicalDetails>}
    </>
  )
}
export function StateView({
  kind,
  title,
  description,
  eyebrow,
  actions,
  onRetry,
  retryLabel,
  details,
  progress,
  testId,
  compact = false,
  headingLevel = 1,
  className,
  children,
}: StateViewProps) {
  const Heading = stateHeadingTag(headingLevel)
  return (
    <section
      className={stateClassName(kind, compact, className)}
      data-kind={kind}
      data-testid={testId}
      role={stateRole(kind)}
      aria-live={busyState(kind) ? 'polite' : undefined}
      aria-busy={kind === 'loading' || kind === 'in-progress' ? true : undefined}
    >
      <StateSpinner kind={kind} />
      <div className="os-state-body">
        {eyebrow ? <p className="os-eyebrow">{eyebrow}</p> : null}
        <Heading className="os-state-title">{title}</Heading>
        {description ? <div className="os-state-description">{description}</div> : null}
        {kind === 'in-progress' ? <StateProgressView progress={progress} title={title} /> : null}
        {children ? <div className="os-state-extra">{children}</div> : null}
        <StateActions actions={actions} onRetry={onRetry} retryLabel={retryLabel} details={details} />
      </div>
    </section>
  )
}
