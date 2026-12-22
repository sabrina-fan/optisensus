import type { Runtime } from '../../runtime';
import { type SheetResult } from '../look/sheets';
import { type Inset, type InsetSamples } from './inset';
import { type Transcriber, type Transcript } from '../speech/index';
import { type TextReader, type TextTrack } from '../text/index';
import type { Measure } from '../types';
export interface ReadReferenceOptions {
    reader?: TextReader;
    transcriber?: Transcriber;
    language?: string;
    /** Where a progress line goes (stderr in the command), and how often. */
    progress?: {
        write: (line: string) => void;
        everyMs: number;
    };
    /** Write describe's pictures (frames.ts) into this directory. */
    pictures?: {
        dir: string;
    };
}
/**
 * inset: the frame around the content when the shots show one (inset.ts). pictures: the sheets written, when asked for.
 * speechFailed: the transcriber failed (its message, first line); the rest of the reading stands, and the speech is
 * then unknown, not absent. textReused: how many of the frames the reader was to read had their lines kept from an
 * earlier describe of the same video, when any had.
 */
export interface ReferenceReading {
    measure: Measure;
    text?: TextTrack;
    transcript?: Transcript;
    inset?: Inset;
    pictures?: SheetResult[];
    speechFailed?: string;
    textReused?: {
        frames: number;
        of: number;
    };
}
/**
 * Where describe keeps the reader's lines of a video's frames (eval/readback-kept.ts): beside the measurement cache
 * (measure/cache.ts), in the working directory, named by the video's bytes and this version. A second describe of the
 * same video, into the same directory or another (a paid one after a free one, say), takes them instead of reading
 * again. They are kept by the bytes of each frame and for one reader: another ffmpeg or another reader reads again.
 */
export declare const describeTextFile: (rt: Runtime, video: string) => Promise<string>;
/**
 * Each shot with the share of its middle picture that is not ground: the sample nearest the middle of the shot's clean
 * interior, clear of the transitions. A shot too short to hold a sample keeps none.
 */
export declare const withShotFills: (m: Measure, s: InsetSamples) => Measure;
export declare const readReference: (rt: Runtime, video: string, o?: ReadReferenceOptions) => Promise<ReferenceReading>;
