import type { Problem } from '../types';
import { type BeatTimes, type SpeechLine } from './dialogue';
import { type MeasuredPace } from './speech-budget';
/** The reference is silent for longer than this between two clips (seconds): the person stopped talking, and the take ends. */
export declare const PAUSE_CUT = 1;
/** A silence of the reference at least this long between two lines is a pause a take may be cut in (seconds). */
export declare const PAUSE_HEARD = 0.3;
/** A cut at a pause or a reference cut is preferred while the part keeps this share of the longest that fits. */
export declare const PREFER_SHARE = 0.75;
/** The longest clip a list may ask for when no model says its own (the bound of "seconds" in a request). */
export declare const LIST_LONGEST = 30;
/** The longest clip the model makes, and the shortest; from: the model's own entry, the caller's number, or the list's bound. */
export interface TakeLimit {
    seconds: number;
    least?: number;
    from: 'model' | 'asked' | 'list';
}
/** The fields of a request the grouping reads; everything else is carried along untouched. */
export interface TakeRequest {
    file?: unknown;
    prompt?: unknown;
    seconds?: unknown;
    cast?: unknown;
    speech?: unknown;
    sitting?: unknown;
    aspect?: unknown;
    sound?: unknown;
    products?: unknown;
    anchor?: unknown;
    firstFrame?: unknown;
    lastFrame?: unknown;
    continues?: unknown;
    videos?: unknown;
    audios?: unknown;
    /** Why this clip stays a call of its own (each shot another outfit, another place): it is never joined to its neighbours. */
    ownTake?: unknown;
    note?: unknown;
}
/** How one shot plays a take: its lines of the take (from 1), or the take running on through a shot no line ends in. */
export interface TakeUse {
    shot: number;
    file: string;
    from?: number;
    until?: number;
    on?: true;
}
export interface Take {
    file: string;
    /** The files of the list whose lines it says (one: a clip that was cut, or left as it was). */
    of: string[];
    /** First and last shot (from 1) and beat. */
    shots: [number, number];
    beats: [number, number];
    lines: number;
    seconds: number;
    /** Why it ends where it does when the run goes on: the model's longest clip, cut at a sentence, a pause or a reference cut; 'line': no sentence ended in reach. */
    cut?: 'sentence' | 'pause' | 'shot' | 'line';
}
/** Two speaking clips next to one another in the reference that stay apart, and why. */
export interface Apart {
    before: string;
    after: string;
    why: string;
}
export interface TakePlan {
    /** The list with its takes in place of the clips they join or cut; the same array when nothing changed. */
    requests: readonly unknown[];
    changed: boolean;
    takes: Take[];
    uses: TakeUse[];
    apart: Apart[];
    /** Seconds the speaking clips were ordered for, and are now. */
    before: number;
    after: number;
    limit: TakeLimit;
    problems: Problem[];
}
/** How the shots of a take play it: each the lines the reference says in it, a shot no line ends in the take running on. */
export declare const usesOf: (file: string, lines: readonly SpeechLine[], times: BeatTimes) => TakeUse[];
/**
 * The takes of a list. times: the template's; limit: the model's longest clip; settled: the files of the list that
 * are made or agreed already (never regrouped); measured: how fast the project's speakers were heard to speak.
 */
export declare const planTakes: (requests: readonly unknown[], o: {
    times: BeatTimes;
    limit: TakeLimit;
    settled?: ReadonlySet<string>;
    measured?: readonly MeasuredPace[];
}) => TakePlan;
/**
 * What a list is told that orders several clips where one take would do: named with the shots, the seconds either way
 * and the command that writes the takes. An error when the model's longest clip is known (the list is refused before
 * anything is paid for), else a warning. A list that is already in takes says nothing.
 */
export declare const takeProblems: (requests: unknown, o: {
    times?: BeatTimes;
    limit?: TakeLimit;
    settled?: ReadonlySet<string>;
    measured?: readonly MeasuredPace[];
}) => Problem[];
