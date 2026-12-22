/**
 * The synthetic round trip: random project -> render -> measure -> compare with the truth the project implies.
 * It answers one question: how well does the measurement read what the renderer drew?
 */
import type { Runtime } from '../../runtime';
import { type SynthOptions } from '../synth/generate';
import type { Score } from '../types';
/**
 * Threads of the encoder of every render, whatever the CPU budget: x264 writes other bytes for another count, and the
 * scores of the same release moved with them (eval-r5, seeds 1-40: 0.869 / 0.8162 at a budget of 3, 0.8682 / 0.8176
 * at 4). Fixed, ledger lines compare across machines and budgets.
 */
export declare const ENCODER_THREADS = 4;
export interface RoundTripOptions {
    seeds: number[];
    workDir: string;
    /** Render scale. The measurement works on thumbnails, so a small render is enough. Default 0.25. */
    scale?: number;
    synth?: Omit<SynthOptions, 'seed'>;
    keep?: boolean;
    onCase?: (done: number, total: number, seed: number) => void;
}
export interface KindStat {
    truth: number;
    found: number;
    kindRight: number;
    startError: number;
    endError: number;
    directionRight: number;
    directed: number;
}
export interface EventStat {
    truth: number;
    found: number;
    howRight: number;
    startError: number;
    directionRight: number;
    directed: number;
    easeRight: number;
}
export interface RoundTripCase {
    seed: number;
    frames: number;
    score: Score;
    falseBoundaries: number;
    falseEvents: number;
    renderMs: number;
    measureMs: number;
}
export interface RoundTripResult {
    cases: RoundTripCase[];
    /** By the true transition kind. */
    boundaries: Record<string, KindStat>;
    /** By the true entrance / exit ('appear:pop', 'disappear:fade' ...). */
    events: Record<string, EventStat>;
    camera: {
        shots: number;
        kindRight: number;
        zoomError: number;
        panError: number;
    };
    falseBoundaries: number;
    falseEvents: number;
}
export declare const runRoundTrip: (rt: Runtime, o: RoundTripOptions) => Promise<RoundTripResult>;
/** The result as plain-text tables for the terminal and for PROGRESS notes. */
export declare const formatRoundTrip: (r: RoundTripResult) => string;
/** Mean of each score dimension over the cases where it had something to compare. */
export declare const meanScores: (cases: {
    score: Score;
}[]) => Record<string, number>;
