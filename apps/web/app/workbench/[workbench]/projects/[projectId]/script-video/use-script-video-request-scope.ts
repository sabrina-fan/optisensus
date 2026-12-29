'use client'

import { useEffect, useState } from 'react'

type RequestKind = 'load' | 'example' | 'copy'
export type RequestToken = { scope: number; sequence: number }
export type OperationToken = { id: number; scope: number }

export class ScriptVideoRequestScope {
  private mounted = false
  private scope = 0
  private scopeSequence = 0
  private load = 0
  private example = 0
  private copy = 0
  private operation: (OperationToken & { label: string }) | null = null
  private operationSequence = 0

  mount(): number {
    const scope = ++this.scopeSequence
    this.mounted = true
    this.scope = scope
    return scope
  }

  unmount(scope: number): void {
    if (this.scope === scope) {
      this.mounted = false
      this.scope = 0
    }
    this.scopeSequence += 1
    this.load += 1
    this.example += 1
    this.copy += 1
    this.operation = null
  }

  currentScope(): number {
    return this.scope
  }

  isScopeCurrent(scope: number): boolean {
    return this.mounted && scope > 0 && this.scope === scope
  }

  private next(kind: RequestKind): RequestToken {
    this[kind] += 1
    return { scope: this.scope, sequence: this[kind] }
  }

  private latest(token: RequestToken, kind: RequestKind): boolean {
    return this.isScopeCurrent(token.scope) && this[kind] === token.sequence
  }

  nextLoad(): RequestToken {
    return this.next('load')
  }

  isLatestLoad(token: RequestToken): boolean {
    return this.latest(token, 'load')
  }

  nextExample(): RequestToken {
    return this.next('example')
  }

  isLatestExample(token: RequestToken): boolean {
    return this.latest(token, 'example')
  }

  nextCopy(): RequestToken {
    return this.next('copy')
  }

  isLatestCopy(token: RequestToken): boolean {
    return this.latest(token, 'copy')
  }

  beginOperation(label: string): OperationToken | null {
    if (!this.mounted || this.operation) return null
    const token = { id: ++this.operationSequence, scope: this.scope }
    this.operation = { ...token, label }
    return token
  }

  isOperationActive(token: OperationToken): boolean {
    return this.isScopeCurrent(token.scope) && this.operation?.id === token.id
  }

  finishOperation(token: OperationToken): void {
    if (this.operation?.id === token.id) this.operation = null
  }

  hasOperation(): boolean {
    return this.operation !== null
  }
}

export function useScriptVideoRequestScope(base: string) {
  const [requests] = useState(() => new ScriptVideoRequestScope())
  useEffect(() => {
    const scope = requests.mount()
    return () => requests.unmount(scope)
  }, [base, requests])
  return requests
}
