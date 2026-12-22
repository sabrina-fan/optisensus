/** `sortKeys=false` keeps insertion order, as `json.dumps` without `sort_keys` does (the ledger's one-line records). */
export declare const canonicalJson: (value: unknown, ensureAscii?: boolean, sortKeys?: boolean) => string;
/** Python `str(value)` for the JSON scalars that end up in endpoint-binding material. */
export declare const pyStr: (value: unknown, whenMissing?: string) => string;
