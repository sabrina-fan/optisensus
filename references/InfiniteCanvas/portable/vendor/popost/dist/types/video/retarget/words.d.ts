/**
 * The words of a spoken track, token by token, in project frames: what a caption needs to light up the word being
 * spoken, and what a phrase anchor needs to find its phrase. Tokens are those of the lines AS WRITTEN (what a caption
 * shows); a name that is spoken differently ("say") is one written token whose time is that of its spoken form.
 */
import { type AlignedToken } from '../align/index';
import type { SpokenWord, Transcript } from '../speech/types';
import type { RetargetPlan } from './index';
export interface VoiceWords {
    fps: number;
    tokens: AlignedToken[];
    /** True when no transcript was available and every time was spread evenly over its line. */
    estimated: boolean;
}
interface Chunk {
    written: string;
    spoken: string;
}
/** A line cut where a "say" entry applies: plain stretches are spoken as written, the others in their spoken form. */
export declare const chunksOf: (line: string, say: RetargetPlan["say"]) => Chunk[];
/**
 * The written tokens of one line with times. heard: the recognised words inside the line's stretch, or undefined to
 * spread the stretch [start, end) evenly.
 */
export declare const lineTokens: (line: string, say: RetargetPlan["say"], start: number, end: number, heard?: SpokenWord[]) => AlignedToken[];
/**
 * lines: the caption lines as written. starts[i], frames[i]: where line i starts on the project's clock and how long
 * it is spoken (0 for a line that is not spoken). transcript: what a transcriber heard in the mixed voice track, on
 * the same clock.
 */
export declare const voiceWords: (o: {
    lines: string[];
    say?: RetargetPlan["say"];
    starts: number[];
    frames: number[];
    fps: number;
    transcript?: Transcript;
}) => VoiceWords;
export {};
