import { AppShell } from '@optisensus/ui'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../lib/shell-config.ts'
import styles from './director-status.module.css'

export type DirectorStatusKind = 'forbidden' | 'unavailable' | 'loading' | 'empty'

export type DirectorStatusAction = {
  label: string
  href?: string
  onClick?: () => void
  tone?: 'primary' | 'secondary' | 'ghost'
  testId?: string
}

type DirectorStatusPageProps = {
  kind: DirectorStatusKind
  title: string
  prompt?: string
  detail?: string
  actions?: readonly DirectorStatusAction[]
  brandHref?: string
  testId: string
}

function DirectorStageArt({ kind }: { kind: DirectorStatusKind }) {
  const quiet = kind === 'empty' || kind === 'loading'
  const locked = kind === 'forbidden' || kind === 'unavailable'
  return (
    <svg
      className={styles.art}
      viewBox="0 0 480 560"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="director-stage-sky" x1="0" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.12" />
          <stop offset="0.62" stopColor="currentColor" stopOpacity="0.32" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0.16" />
        </linearGradient>
        <radialGradient id="director-stage-glow" cx="50%" cy="48%" r="52%">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.4" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="480" height="560" fill="url(#director-stage-sky)" />
      <circle cx="240" cy="280" r="190" fill="url(#director-stage-glow)" />
      <g stroke="currentColor" strokeOpacity="0.28" strokeWidth="1.25">
        <path d="M0 306H480M0 330H480M0 356H480" />
        <path d="M240 306L120 560M240 306L188 560M240 306L292 560M240 306L360 560" />
      </g>
      <g transform="translate(240 280)" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <rect
          x="-62"
          y="-62"
          width="124"
          height="124"
          rx="22"
          strokeOpacity={quiet ? 0.42 : 0.72}
          strokeDasharray={quiet ? '6 9' : undefined}
        />
        {locked ? (
          <g fill="none" strokeOpacity="0.82">
            <path d="M-10 -3v-7a10 10 0 0 1 20 0v7" />
            <rect x="-16" y="-3" width="32" height="25" rx="6" fill="currentColor" fillOpacity="0.12" />
            <path d="M0 8v6" />
          </g>
        ) : (
          <g fill="none" strokeOpacity="0.7">
            <path d="M0 -32L27 -16v32L0 32 -27 16v-32z" fill="currentColor" fillOpacity="0.1" />
            <path d="M0 -32v64M-27 -16L0 0l27 -16" strokeOpacity="0.55" />
          </g>
        )}
      </g>
    </svg>
  )
}

export function DirectorStatusPage({
  kind,
  title,
  prompt,
  detail,
  actions = [],
  brandHref,
  testId,
}: DirectorStatusPageProps) {
  const busy = kind === 'loading'
  const brand = brandHref ? { ...PUBLIC_BRAND, href: brandHref } : PUBLIC_BRAND
  return (
    <AppShell brand={brand} offlineCopy={SHELL_OFFLINE_COPY} testId={`${testId}-shell`}>
      <div className={styles.page} data-testid={testId} data-kind={kind}>
        <section
          className={styles.card}
          aria-labelledby="director-status-title"
          aria-busy={busy || undefined}
        >
          <div className={styles.visual}>
            <DirectorStageArt kind={kind} />
          </div>
          <div className={styles.copy}>
            <div className={styles.eyebrowRow}>
              <p className={styles.eyebrow}>三维导演台</p>
              {busy ? <span className={styles.spinner} role="presentation" aria-hidden="true" /> : null}
            </div>
            <h1 id="director-status-title" className={styles.title}>
              {title}
            </h1>
            {prompt ? (
              <p
                className={styles.prompt}
                role={kind === 'forbidden' || kind === 'unavailable' ? 'alert' : undefined}
              >
                {prompt}
              </p>
            ) : null}
            {detail ? (
              <p
                className={styles.detail}
                role={busy ? 'status' : undefined}
                aria-live={busy ? 'polite' : undefined}
              >
                {detail}
              </p>
            ) : null}
            {actions.length > 0 ? (
              <div className={styles.actions}>
                {actions.map((action) => {
                  const className = `os-button os-button--${action.tone ?? 'secondary'} ${styles.action}`
                  if (action.onClick) {
                    return (
                      <button
                        key={action.label}
                        type="button"
                        className={className}
                        onClick={action.onClick}
                        data-testid={action.testId}
                      >
                        {action.label}
                      </button>
                    )
                  }
                  return (
                    <a
                      key={action.href + action.label}
                      className={className}
                      href={action.href}
                      data-testid={action.testId}
                    >
                      {action.label}
                    </a>
                  )
                })}
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </AppShell>
  )
}
