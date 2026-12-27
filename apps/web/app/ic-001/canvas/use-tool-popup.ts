import { useEffect, useRef, type RefObject } from 'react'

export function useToolPopup(trigger: RefObject<HTMLButtonElement | null>, close: () => void) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('a[href],button:not(:disabled)')?.focus()
  }, [])
  useEffect(() => {
    function outside(event: Event) {
      const target = event.target
      if (target instanceof Node && !panel.current?.contains(target) && !trigger.current?.contains(target))
        close()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [trigger, close])
  return panel
}
