/**
 * `popost video voice narrator`: makes the narration voice of a speaker whose AI clips speak (voice/narration.ts), so
 * that the narration over the video's other spans speaks with the voice of the clips. A catalog voice the user named
 * is that voice as it is; an upload is cloned with the user's statement (--consent); the model's own voice is cloned
 * from the speaker's speech in the generated clips: the first (voice) clip's, and, while that is under the platform's
 * recommended length (SAMPLE.goodSeconds), the speech of their next clips joined to it. When the clips are not made yet the command
 * says so and makes nothing (the clone comes after the clips). When cloning is not possible it records the --fallback
 * catalog voice with the reason, which every fill that speaks it repeats for the delivery notes.
 */
import type { Runtime } from '../../runtime';
import { type NarrationVoice } from './narration';
export interface NarratorOptions {
    speaker: string;
    consent: boolean;
    fallback?: string;
    name?: string;
    language?: 'zh' | 'en';
    ignoreMissing?: boolean;
}
export interface NarratorResult {
    narration: NarrationVoice;
    made: boolean;
    notes: string[];
}
/** Cloning is not possible, for the reason in the message: the fallback applies. */
export declare class NoClone extends Error {
    name: string;
}
/** The speaker's clips are not all made yet: nothing was made; run again once they are (no fallback). */
export declare class ClipsFirst extends Error {
    name: string;
}
/** Makes (or reads) the narration voice of a speaker; see the head of this file. */
export declare const makeNarrator: (rt: Runtime, dir: string, o: NarratorOptions) => Promise<NarratorResult>;
