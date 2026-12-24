import type { ExtensionOutputReference } from '@optisensus/extensions'
import { randomUUID } from 'node:crypto'

type LedgerEntry = {
  readonly reference: ExtensionOutputReference
  readonly output: unknown
}

export class ExtensionOutputLedger {
  private readonly byNamespace = new Map<string, LedgerEntry[]>()

  register(ownerNamespace: string, output: unknown): ExtensionOutputReference {
    const reference: ExtensionOutputReference = Object.freeze({ outputId: `out_${randomUUID()}` })
    const entries = this.byNamespace.get(ownerNamespace) ?? []
    entries.push({ reference, output })
    this.byNamespace.set(ownerNamespace, entries)
    return reference
  }

  list(ownerNamespace: string): readonly ExtensionOutputReference[] {
    const entries = this.byNamespace.get(ownerNamespace) ?? []
    return Object.freeze(entries.map((entry) => entry.reference))
  }
}
