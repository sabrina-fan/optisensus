export declare const DEFAULT_KEY_ENV = "POPOST_API_KEY";
/** The key page of the official service; `PopostClient` swaps in the page of the origin it talks to. */
export declare const DEFAULT_KEY_PAGE = "https://popost.ai/account/api-keys";
/** Python `"%d"` for whole numbers, `"%s"` otherwise; booleans and missing values print the fallback ("unknown"). */
export declare const num: (value: unknown, fallback?: string) => string;
/** The account's cloud-sync switch is off (it lives on the Connections & API Key page, `manageUrl`). */
export declare const cloudSyncOffText: (manageUrl: string) => string;
/** Only known fields are read; the server's own text is appended as it is, truncated. */
export declare const describeError: (code: string | undefined, serverMessage?: unknown, details?: unknown, keyEnv?: string) => string;
