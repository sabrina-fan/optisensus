/**
 * Checks of words: words files on audio materials, phrase spans (which sound, whether and how often the phrase is
 * spoken, how sure its time is) and caption tracks that follow the words. Positions in messages are seconds.
 */
import type { CaptionTrack, Problem, Span } from '../types';
import type { SpanFrames } from '../timeline/spans';
import { type TrackWords } from '../timeline/words';
import { type CheckContext } from './check-common';
/** Below this confidence the time of a phrase is a guess (src/align: about 0.5 misheard, about 0.2 interpolated). */
export declare const SURE = 0.4;
/** The track whose words a phrase span ("of") or a caption track ("words") means, or the Problem why it is not clear. */
export declare const wordsSource: (ctx: CheckContext, of: string | boolean | undefined, at: {
    none: string;
    key: string;
}, lead: string, need: string) => {
    words?: TrackWords;
    problem?: Problem;
};
/** Problems of a span with a frame anchor that also carries fields of a phrase span. */
export declare const phraseKeysUnused: (span: Span, at: string, what: string) => Problem[];
/** A phrase span: which sound, whether and how often the phrase is spoken there, and its frames. */
export declare const checkPhraseSpan: (ctx: CheckContext, span: Span, at: string, what: string) => {
    problems: Problem[];
    frames?: SpanFrames;
};
/** Words files on materials: only on audio, and readable (what the build step found). Files on disk: check.ts. */
export declare const checkWordsMaterials: (ctx: CheckContext) => Problem[];
/** A caption track's "words", "reveal" and "spoken": the sound it follows, or why it cannot follow one. */
export declare const captionWords: (ctx: CheckContext, t: CaptionTrack, at: string) => {
    problems: Problem[];
    words?: TrackWords;
};
