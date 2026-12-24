export type Rational = { readonly n: bigint; readonly d: bigint }

function abs(value: bigint): bigint {
  return value < 0n ? -value : value
}

function gcd(left: bigint, right: bigint): bigint {
  let a = abs(left)
  let b = abs(right)
  while (b !== 0n) {
    const next = a % b
    a = b
    b = next
  }
  return a
}

export function reduce(n: bigint, d: bigint): Rational {
  if (d === 0n) return { n: 0n, d: 1n }
  const divisor = gcd(n, d)
  const sign = d < 0n ? -1n : 1n
  return { n: (n / divisor) * sign, d: abs(d / divisor) }
}

export function formatRational(value: Rational): string {
  const reduced = reduce(value.n, value.d)
  return reduced.d === 1n ? reduced.n.toString() : `${reduced.n}/${reduced.d}`
}

export function compareRational(left: Rational, right: Rational): number {
  const value = left.n * right.d - right.n * left.d
  return value < 0n ? -1 : value > 0n ? 1 : 0
}
