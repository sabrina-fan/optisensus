/**
 * A spoken line fitted to its beat by a small change of tempo (--fit-tempo <max>). A line that would run over its beat
 * is sped up, its pitch kept (ffmpeg atempo), only as far as it needs and never past the cap; what is still over
 * re-flows as before. The word times the speaker gave are scaled with it, and a note says what was done to each line.
 */
import type { Runtime } from '../../runtime';
import { type VoiceLine } from '../voice/index';
/** The cap to suggest: a line up to 12% faster is hardly heard as faster. */
export declare const SUGGESTED_TEMPO = 1.12;
/** The highest cap accepted: past it a voice sounds hurried. */
export declare const MAX_TEMPO = 1.5;
/** Why a cap is refused, or undefined when it is a number from 1 (never faster) to MAX_TEMPO. */
export declare const tempoCapProblem: (max: number) => string | undefined;
/** The tempo that brings a line of `spoken` frames (and its tail) into a beat of `slot` frames, at most `max`; 1 when it fits. */
export declare const tempoFor: (spoken: number, slot: number, max: number) => number;
/** The clip of a line at a tempo, written over the clip and measured again; the speaker's word times are scaled with it. */
export declare const speedUp: (rt: Runtime, line: VoiceLine, tempo: number, fps: number) => Promise<VoiceLine>;
export interface TempoNotes {
    /** The lines as written, their beats' frames, the frames each was spoken in before and after, and the tempos. */
    captions: string[];
    slots: number[];
    before: number[];
    after: number[];
    tempos: number[];
    max: number;
    fps: number;
}
/** One note per line sped up (how long it was, its beat, the tempo, whether it fits now) and one summary. */
export declare const tempoNotes: (o: TempoNotes) => string[];
export interface TempoFit {
    lines: VoiceLine[];
    tempos: number[];
    notes: string[];
}
/** Speeds up every line that would run over its beat (slots[i]: frames of beat i), by at most `max`. */
export declare const fitTempo: (rt: Runtime, o: {
    lines: VoiceLine[];
    captions: string[];
    slots: number[];
    max: number;
    fps: number;
}) => Promise<TempoFit>;
