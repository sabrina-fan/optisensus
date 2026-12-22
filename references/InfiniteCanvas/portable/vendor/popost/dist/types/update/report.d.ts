import type { Runtime } from '../runtime';
/** npm's stderr in a message is cut to this many characters (its end, where npm says what went wrong). */
export declare const DETAIL_MAX = 300;
/** `text` without credential values, tokens in the forms npm prints them, and the user's home directory (shown as `~`). */
export declare const safeText: (rt: Runtime, text: string) => string;
/** The end of what a program wrote to stderr, safe and at most `max` characters. */
export declare const safeDetail: (rt: Runtime, text: string, max?: number) => string;
