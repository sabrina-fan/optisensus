import { useEffect, useRef } from 'react'

export function useStreamRef() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = ref.current
    if (element) element.scrollTop = element.scrollHeight
  })
  return ref
}
