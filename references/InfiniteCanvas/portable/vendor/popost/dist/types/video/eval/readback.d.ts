import type { TextTrack } from '../text/types';
import type { Transcript } from '../speech/types';
import type { Problem, Resolved } from '../types';
import { type RetargetPlan } from '../retarget/index';
import { type ShotText } from './legibility';
import { type CaptionContrast } from './contrast';
export interface ReadbackLine {
    id: string;
    text: string;
    start: number;
    end: number;
    /** What the text reader found in that place and time, and how close it is (1 = the same words). */
    read?: string;
    legible: number;
    /** What was heard while the line was up, and how close it is to the line; undefined when speech was not checked. */
    heard?: string;
    heardScore?: number;
    /** Frames from the first word heard to the line's appearance (positive: the caption comes after the word). */
    lag?: number;
}
export interface Readback {
    lines: ReadbackLine[];
    /** Share of the text items that were read back (legible >= 0.7). */
    legibleShare: number;
    /** Share of the spoken lines that were heard (heardScore >= 0.5); undefined when speech was not checked. */
    heardShare?: number;
    meanLag?: number;
    /** Per shot, how large the text the reader read is (legibility.ts). */
    shots: ShotText[];
    /** Per caption and shot, how far it stands out from what is behind it (contrast.ts); empty when not measured. */
    contrast: CaptionContrast[];
    problems: Problem[];
}
/** 1 when b contains a (as a whole or nearly), falling towards 0 with the edits needed. */
export declare const closeness: (expected: string, found: string) => number;
/**
 * spoken: which item ids are spoken lines (the cues of the caption track when the project has a voice).
 * text: what the text reader found in the render. transcript: what the transcriber heard in it.
 * spokenForms: how each cue of the spoken track is said, by cue index; say: the plan's spoken forms, applied to a cue's
 * own text (a plan whose beats are not all drawn has fewer cues than lines, so an index into its lines would slip).
 */
export declare const readback: (resolved: Resolved, text: TextTrack, o?: {
    transcript?: Transcript;
    spokenTrack?: string;
    spokenForms?: string[];
    say?: RetargetPlan["say"];
    contrast?: CaptionContrast[];
}) => Readback;
