/**
 * How fast a voice speaks: characters a second, found by having it speak one sentence and measuring the clip. With
 * it a line can be given a budget before anything is spoken: a beat of 2 s holds 9 characters of a voice that says
 * 4.6 a second. Six automatic videos ran 24% to 76% longer than their references because the model that wrote the
 * lines did not know this number.
 * Characters are counted as the engine counts them everywhere (spokenChars: no spaces, no punctuation), so a pace
 * is per script: full-width characters for Chinese, Japanese and Korean, letters and digits otherwise.
 */
import type { Runtime } from '../../runtime';
import type { PriceItem } from '../wallet';
import { type Speaker } from './index';
export type Script = 'cjk' | 'latin';
/**
 * What a voice is timed on: four short lines, each spoken on its own, as the lines of a video are. One long sentence
 * was tried first: its commas are pauses a short line does not have, the pace came out low (3.8 for a voice whose
 * lines run at about 4.3), and seven videos made on those budgets were 9% to 16% shorter than their references.
 */
export declare const PACE_SAMPLE: Record<Script, string[]>;
export interface PaceOptions {
    speaker: Speaker;
    voice?: string;
    speed?: number;
    script: Script;
    /** The lines to time the voice on. Default: PACE_SAMPLE of the script (give lines in the language the video will be in). */
    sample?: string[];
    /** Where measured paces are kept, so that a voice is timed once. */
    cacheFile?: string;
}
/** What timing the voice costs: nothing when its pace is in the cache or a speaker of the user's own speaks it; else popost.ai's speech of the sample lines (free quotes). */
export declare const pacePrice: (rt: Runtime, o: Omit<PaceOptions, "speaker">) => Promise<PriceItem[]>;
/** Characters a second of this voice at this speed (one decimal). Speaks the sample lines once unless the pace is in the cache. */
export declare const measureVoicePace: (rt: Runtime, o: PaceOptions) => Promise<number>;
/** The most characters a line may have in each beat: what the voice says in that time, never under 2. */
export declare const lineBudgets: (seconds: number[], pace: number) => number[];
/** A line may be this much over its budget before it is refused: a voice does not keep one pace to the character. */
export declare const BUDGET_SLACK = 1.1;
export declare const scriptOfLanguage: (language: string | undefined, text: string) => Script;
