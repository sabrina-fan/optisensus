/**
 * The layered description of a reference video, laid out for a model with a small context: a card, the numbered beats
 * and one line per shot, one file per shot. Built from the measurement (and the text cues and the speech when readers
 * were available) by a program; no model writes any of it. A key ending in "~" would be an inference; everything
 * written here is measured.
 */
import type { Measure } from '../types';
import { type Inset } from './inset';
import type { Transcript } from '../speech/types';
import type { TextTrack } from '../text/types';
import type { Unrecovered } from '../types';
import { type SpeechFile } from './speech-kind';
import { type SoundFile } from '../sound/reading';
export interface Description {
    /** File name (relative to reference/) -> content. */
    files: Record<string, string>;
    /** Rough size of each file in tokens, for the map in REFERENCE.md. */
    tokens: Record<string, number>;
    /** What the reading did not recover (unrecovered.ts): the list REFERENCE.md prints, for unrecovered.json. */
    unrecovered: Unrecovered[];
}
/** A rough count that is good enough to plan a context: CJK characters count one each, other text four characters a token. */
export declare const roughTokens: (text: string) => number;
/**
 * name: what to call the reference in the card (not a file name of a private data set). inset: the frame around the
 * content (inset.ts). o.pictures: the pictures of frames.ts were written beside the text, which then names them.
 * o.speech: the record of the speech's kind (speech-kind.ts): the card says it, and confirmed kinds shape the beats.
 * o.sound: the reading of the sound (sound/reading.ts): the card and timeline.md say it.
 */
export declare const describeReference: (m: Measure, text: TextTrack | undefined, name: string, transcript?: Transcript, inset?: Inset, o?: {
    pictures?: boolean;
    speech?: SpeechFile;
    sound?: SoundFile;
}) => Description;
