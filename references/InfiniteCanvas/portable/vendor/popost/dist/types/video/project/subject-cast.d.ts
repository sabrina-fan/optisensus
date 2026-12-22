import type { Runtime } from '../../runtime';
import type { FootageInfo } from '../types';
export declare const CAST_RECEIPT = ".cast.json";
/** Writes the cast a request named beside its file (absolute), when it is not there already as it is. */
export declare const writeCastReceipt: (rt: Runtime, file: string, cast: readonly string[]) => Promise<void>;
/** The cast roles each of these files (paths in the project) shows ([] when a record says no one); a file no record speaks of is left out. root: absolute. */
export declare const castOf: (rt: Runtime, root: string, files: readonly string[]) => Promise<Map<string, string[]>>;
/** Integrated loudness (LUFS) at or above which a clip's sound is audible: quieter is room tone or nothing. */
export declare const AUDIBLE_LUFS = -50;
/**
 * Why each of these clips (paths in the project, with the facts of their material) may show someone who speaks: its
 * facts carry speech (a speech receipt or an observation), or its sound is audible, with its loudness. A clip without
 * either is left out. Measured with ffmpeg's loudness meter: a few hundredths of a second a clip.
 */
export declare const heardOf: (rt: Runtime, root: string, clips: readonly {
    file: string;
    facts?: FootageInfo;
}[]) => Promise<Map<string, string>>;
