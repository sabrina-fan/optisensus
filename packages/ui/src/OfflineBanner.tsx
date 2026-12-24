'use client'

import { useEffect, useState } from 'react'

export type OfflineCopy = {
  offlineTitle: string
  offlineDescription: string
  restoredTitle: string
  restoredDescription: string
  dismissLabel: string
}

type BannerState = 'hidden' | 'offline' | 'restored'

export function OfflineBanner({ copy }: { copy: OfflineCopy }) {
  const [state, setState] = useState<BannerState>('hidden')

  useEffect(() => {
    const onOffline = () => setState('offline')
    const onOnline = () => {
      setState((current) => (current === 'offline' ? 'restored' : current))
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) setState('offline')
    window.addEventListener('offline', onOffline)
    window.addEventListener('online', onOnline)
    return () => {
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('online', onOnline)
    }
  }, [])

  if (state === 'hidden') return null
  const offline = state === 'offline'
  return (
    <div
      className="os-offline-banner"
      data-testid="offline-banner"
      data-state={state}
      role="status"
      aria-live="polite"
    >
      <div className="os-offline-banner-text">
        <strong>{offline ? copy.offlineTitle : copy.restoredTitle}</strong>
        <span>{offline ? copy.offlineDescription : copy.restoredDescription}</span>
      </div>
      {offline ? null : (
        <button
          type="button"
          className="os-button os-button--ghost os-button--small"
          onClick={() => setState('hidden')}
          data-testid="offline-banner-dismiss"
        >
          {copy.dismissLabel}
        </button>
      )}
    </div>
  )
}
