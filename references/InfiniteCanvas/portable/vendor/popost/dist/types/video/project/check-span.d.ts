/**
 * Checks of a span (the "during" of an item, a cue or an audio track): placed by a segment and frames, or by a phrase
 * of the words (check-words.ts); either way not empty and not wholly outside the video.
 */
import type { Problem, Span } from '../types';
import { type SpanFrames } from '../timeline/spans';
import { type CheckContext } from './check-common';
export declare const checkSpan: (ctx: CheckContext, span: Span, at: string, what: string) => {
    problems: Problem[];
    frames?: SpanFrames;
};
