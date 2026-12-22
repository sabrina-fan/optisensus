import type { TranscriptFormat } from './transcript';
export declare const REQUEST_MESSAGES = 3;
/** UTF-16 units, as the platform counts them. */
export declare const REQUEST_MAX_CHARS = 4000;
/** At most `max` UTF-16 units, cut at a whole code point, with an ellipsis when cut. */
export declare const cutText: (text: string, max: number) => string;
/** The user's first words in a cleaned transcript; undefined for a plain-text transcript or when there are none. */
export declare const extractRequest: (cleanedText: string, format: TranscriptFormat) => string | undefined;
