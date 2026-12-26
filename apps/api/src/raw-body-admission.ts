export type RawBodyLease = {
  reserve(bytes: number): boolean
  release(): void
}

export class RawBodyAdmission {
  private active = 0
  private reservedBytes = 0
  private readonly maxConcurrent: number
  private readonly maxInFlightBytes: number

  constructor(maxConcurrent: number, maxInFlightBytes: number) {
    this.maxConcurrent = maxConcurrent
    this.maxInFlightBytes = maxInFlightBytes
  }

  acquire(): RawBodyLease | undefined {
    if (this.active >= this.maxConcurrent) return undefined
    this.active += 1
    let chargedBytes = 0
    let released = false
    return {
      reserve: (bytes: number): boolean => {
        if (released) return false
        const amount = Math.max(0, bytes)
        if (this.reservedBytes + amount > this.maxInFlightBytes) return false
        this.reservedBytes += amount
        chargedBytes += amount
        return true
      },
      release: (): void => {
        if (released) return
        released = true
        this.active -= 1
        this.reservedBytes -= chargedBytes
      },
    }
  }
}
