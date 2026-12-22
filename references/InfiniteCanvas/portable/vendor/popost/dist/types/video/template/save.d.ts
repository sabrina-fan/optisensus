import type { Runtime } from '../../runtime';
import type { Inset } from '../describe/inset';
import type { Measure, Problem, Unrecovered } from '../types';
import type { Elements } from '../elements/types';
import type { Transcript } from '../speech/types';
import { type SpeechFile } from '../describe/speech-kind';
import { type SoundFile } from '../sound/reading';
import type { TextTrack } from '../text/types';
import { type TemplatePackage } from './types';
/** A content hash of a measurement: the first 16 hex digits of the SHA-256 of its canonical JSON. */
export declare const measureHash: (m: Measure) => string;
export declare const jsonText: (v: unknown) => string;
export interface SaveOptions {
    /** Choose the output rate before converting the template's shots and beats. */
    fps?: number;
    measure: Measure;
    text?: TextTrack;
    transcript?: Transcript;
    /** The frame around the content, when describe found one (inset.json). */
    inset?: Inset;
    name: string;
    /** Where it came from, for people; never a file name of a private data set. Default: the name. */
    label?: string;
    outDir: string;
    /** Optional source directory for portable replication constraints, even without an elements reading. */
    referenceDir?: string;
    /**
     * The reading of the frames (elements.json, already checked) and the directory describe wrote, which holds its
     * pictures. measure: the measurement its shot numbers refer to, when the measure above has its shots cut in parts
     * (--max-shot); by default the measure above.
     */
    reading?: {
        elements: Elements;
        dir: string;
        measure?: Measure;
    };
    /** What was not recovered of the reference: describe's list (unrecovered.json) and what the reader added. Kept in the template. */
    unrecovered?: Unrecovered[];
    /**
     * The record of the speech's kind (speech.json, confirmed): the beats follow it and the template keeps the kinds.
     * Without it (a reference described before the record existed) every heard word is a line, as before.
     */
    speech?: SpeechFile;
    /** The reading of the reference's sound (sound.json): the template keeps its facts and the default sound plan. */
    sound?: SoundFile;
}
export declare const saveTemplate: (rt: Runtime, o: SaveOptions) => Promise<{
    problems: Problem[];
}>;
/** A template directory that cannot be read as one. The message says what to do. */
export declare class TemplateError extends Error {
    name: string;
}
export declare const loadTemplate: (rt: Runtime, dir: string) => Promise<TemplatePackage>;
