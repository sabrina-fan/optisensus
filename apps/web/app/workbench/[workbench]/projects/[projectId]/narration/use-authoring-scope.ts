'use client'

import { useEffect, useLayoutEffect, useRef } from 'react'
import { AuthoringScope, type AuthoringTarget } from './authoring-scope.ts'

export function useAuthoringScope(target: AuthoringTarget): AuthoringScope {
  const ref = useRef<AuthoringScope | null>(null)
  if (ref.current === null) ref.current = new AuthoringScope(target)
  const scope = ref.current
  useLayoutEffect(() => {
    scope.sync(target)
  })
  useEffect(() => () => scope.invalidate(), [scope])
  return scope
}
