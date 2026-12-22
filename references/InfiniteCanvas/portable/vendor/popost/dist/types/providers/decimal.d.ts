/**
 * Exact decimal arithmetic for prices (Python `decimal.Decimal` as the CLI used it): parse, multiply by an integer,
 * compare, print. Prices are credits, so JS floats would be fine for integers, but a quote must never be bound to a
 * rounded price, and the printed digits (`"12.50"`, `"25.0"`) match what the Python CLI wrote into quotes.
 */
export declare class Decimal {
    private readonly int;
    private readonly scale;
    private constructor();
    /** `null` when `text` is not a finite decimal number (callers tell NaN/Inf from garbage with `isNonFinite`). */
    static parse(text: string): Decimal | null;
    static isNonFinite: (text: string) => boolean;
    times(count: number): Decimal;
    plus(other: Decimal): Decimal;
    compare(other: Decimal): number;
    equals: (other: Decimal) => boolean;
    isZero: () => boolean;
    isNegative: () => boolean;
    toString(): string;
}
/** `Decimal(str(value))` for a JSON value (number or string). */
export declare const decimalOf: (value: unknown) => Decimal | null;
