/**
 * The one list of what a reading did not recover (types.ts, Unrecovered): the kind of a change no standard transition
 * explains and that has no measured path, the shape of an edge no model fits, a camera that could not be read, text or
 * speech no tool read, a beat the reader or the recogniser was not sure of, a caption colour that could not be told.
 * Each with where it is, why, and how to settle it. describe writes it as unrecovered.json and lists it in
 * REFERENCE.md; whoever reads the frames appends to it in elements.json. Pure.
 */
import type { Transcript } from '../speech/types';
import type { TextTrack } from '../text/types';
import type { Measure, Unrecovered } from '../types';
import { type Beat } from './beats';
import type { SpeechFile } from './speech-kind';
export declare const UNRECOVERED_FILE = "unrecovered.json";
export interface ReadWith {
    text?: TextTrack | undefined;
    transcript?: Transcript | undefined;
    beats?: readonly Beat[];
    speech?: Pick<SpeechFile, 'status' | 'why'>;
}
/** Everything the reading did not recover, the changes first, then the shots, then what no tool read. */
export declare const unrecoveredOf: (m: Measure, r?: ReadWith) => Unrecovered[];
/** Where an entry is, in a few words. */
export declare const whereText: (u: Unrecovered) => string;
/** One entry as a line of a list. */
export declare const unrecoveredLine: (u: Unrecovered) => string;
/** At most this many entries are listed in REFERENCE.md; the file has all. */
export declare const LISTED = 12;
/** unrecovered.json. */
export declare const unrecoveredFile: (list: readonly Unrecovered[]) => Record<string, unknown>;
