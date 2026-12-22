import type { Runtime } from '../../runtime';
import type { PriceItem, Wallet } from '../wallet';
import { type SoundMeasure } from './measure';
import { type SoundAnalysisRecord } from './reading';
/** What the platform analyses: a 16 kHz, one-channel, 16-bit WAV of at most ten minutes and 20 MB. */
export declare const MAX_ANALYSIS_SECONDS = 600;
export declare const MAX_ANALYSIS_BYTES: number;
/** The sound of a video as the listener hears it (16 kHz, one channel), with its hash and length. */
export interface HeardSound {
    bytes: Uint8Array;
    sha256: string;
    seconds: number;
}
export declare const heardSound: (rt: Runtime, video: string) => Promise<HeardSound>;
/** The measurement of a file's sound; cuts and motion: the picture's events in seconds. */
export declare const measureFile: (rt: Runtime, file: string, picture?: {
    cuts?: readonly number[];
    motion?: readonly number[];
}) => Promise<SoundMeasure>;
/**
 * What the listener will do for this sound, decided before anything is paid: kept (an earlier reading of the same
 * sound, in the sound.json that is there), to run (with its price), or not at all (with the reason).
 */
export type AnalysisPlan = {
    kind: 'kept';
    record: SoundAnalysisRecord;
} | {
    kind: 'run';
    credits: number;
    item: PriceItem;
} | {
    kind: 'none';
    record: SoundAnalysisRecord;
};
export declare const planAnalysis: (rt: Runtime, sound: HeardSound | undefined, o?: {
    skip?: boolean;
    before?: unknown;
    what?: string;
}) => Promise<AnalysisPlan>;
/**
 * Runs the analysis of a sound within `wallet`. A job of the same sound made before is read back or waited for (not
 * charged again); a failed one is followed by a new job under the key after it. A failure of the listener is a record
 * ('failed', with the reason), never the end of the reading: only a refused price stops the command, before anything
 * is charged (the caller's walletFor).
 */
export declare const runAnalysis: (rt: Runtime, sound: HeardSound, wallet: Wallet, language?: "en" | "zh") => Promise<SoundAnalysisRecord>;
