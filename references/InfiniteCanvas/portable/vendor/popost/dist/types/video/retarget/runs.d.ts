import type { Problem } from '../types';
export declare const CONTINUE = "continue";
/** A footage file's own frame rate and length in its own frames. */
export interface FootageClock {
    fps: number;
    frames: number;
}
/** What a clip says, in seconds of the clip. */
export interface ClipSpeech {
    /** Its words, in order: heard in this very clip, else the slot each line was asked for. */
    spans: readonly (readonly [number, number])[];
    /** true: heard (popost video speech-check, or an observation); false: the asked slots. */
    heard: boolean;
    /** Where it says the line of each beat its receipt names: heard when measured, else asked. */
    beats: Readonly<Record<number, {
        at: number;
        to: number;
    }>>;
}
/** Shots first to last (from 0) of one clip: the first plays it from its own "in", the others continue it. */
export interface ShotRun {
    file: string;
    first: number;
    last: number;
}
/**
 * A run whose speech needs more frames than its shots have: it is lengthened to need frames. from: the second of the
 * clip it starts at; lead: an "in" that would skip most of a long silence before the first word.
 */
export interface SpeechHold {
    run: ShotRun;
    start: number;
    frames: number;
    need: number;
    from: number;
    speech: [number, number];
    heard: boolean;
    lead?: number;
}
/** "in": "continue" on the first shot, on a shot that is not footage, or after a shot of other footage or none. */
export declare const continueProblems: (shots: readonly unknown[]) => Problem[];
/**
 * The source frame each shot starts at (undefined for a shot that is not footage): its "in" (0 when left out), or for
 * "continue" the frame the shot before shows right after its last one: its start plus its length on the canvas
 * (lengths, after any re-flow) at its speed, counted in the clip's frames (timeline/footage.ts, sourceFrame).
 */
export declare const sourceStarts: (shots: readonly unknown[], lengths: readonly number[], fps: number, clocks?: Readonly<Record<string, FootageClock>>) => {
    ins: (number | undefined)[];
    problems: Problem[];
};
/** The runs of the shots: each footage shot that does not continue begins one. */
export declare const shotRuns: (shots: readonly unknown[]) => ShotRun[];
/** The runs that sound their clip: not muted ("audio": false) and not under a bed, which carries the sound instead. */
export declare const soundingRuns: (shots: readonly unknown[], beds: readonly {
    shots: readonly [number, number];
}[]) => ShotRun[];
export interface HoldInput {
    shots: readonly unknown[];
    /** Where each shot starts and how long it is, on the canvas, before any run is lengthened. */
    starts: readonly number[];
    lengths: readonly number[];
    fps: number;
    /** Frames of air a run keeps after its last word (LINE_TAIL). */
    tail: number;
    footage?: Readonly<Record<string, FootageClock>>;
    speech?: Readonly<Record<string, ClipSpeech>>;
    beds?: readonly {
        shots: readonly [number, number];
    }[];
}
/**
 * What the speech of the clips asks of their runs: refusals (a word cut at a run's start, a word no run plays, a
 * word two runs play), and the runs that must be lengthened to hold their words and the tail.
 */
export declare const speechHolds: (o: HoldInput) => {
    holds: SpeechHold[];
    problems: Problem[];
};
/** The piecewise linear map that lengthens each held run to its need: the shots after it move later. */
export declare const stretchMap: (holds: readonly SpeechHold[], total: number) => {
    map: (frame: number) => number;
    total: number;
};
/** A sentence for each lengthened run, for the fill's notes. */
export declare const holdNotes: (holds: readonly SpeechHold[], fps: number) => string[];
/**
 * Where the lines of the beats a clip says fall on the canvas, from its runs as they finally are (starts, lengths and
 * source starts after any lengthening): a line at t seconds of the clip is on the frame of its run where the clip
 * shows t. A beat is placed by the run that plays its line's start (the last that starts before it). The lines of a
 * clip laid over a shot (an item) fall where the item plays them.
 */
export declare const saidBeats: (o: {
    shots: readonly unknown[];
    starts: readonly number[];
    lengths: readonly number[];
    ins: readonly (number | undefined)[];
    fps: number;
    itemSpans?: ReadonlyMap<number, ReadonlyMap<number, readonly [number, number]>>;
    footage?: Readonly<Record<string, FootageClock>>;
    speech?: Readonly<Record<string, ClipSpeech>>;
    beds?: readonly {
        shots: readonly [number, number];
    }[];
}) => Map<number, {
    from: number;
    to: number;
}>;
