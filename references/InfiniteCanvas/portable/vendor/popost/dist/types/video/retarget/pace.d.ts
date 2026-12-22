/**
 * What a voice does to the time. Without a voice the reference's pace predicts it: a warning for a line with more
 * characters than the reference's speaker said in a beat that long. After speaking, the spoken lengths say it: a note
 * for every line spoken more than 25% longer than its beat, and one summary note. A note names the line, its frames and
 * one fix; a weak model reads them, so they stay short.
 */
import type { Problem } from '../types';
/** A line is reported when it is (or would be) spoken more than this many times as long as its beat. */
export declare const OVERRUN = 1.25;
/** Characters a speaker says a second, and the language they were counted in (src/speech paceOf). */
export interface Pace {
    charactersPerSecond: number;
    language: string;
}
/** The characters a pace counts: neither spaces nor punctuation. */
export declare const spokenChars: (line: string) => string[];
export declare const clip: (line: string) => string;
/**
 * Lines that would take longer to say than their beat at the reference's pace (more than OVERRUN times what its speaker
 * said in that time). slots[i]: frames of beat i. A line in another script than the speech is not judged: a character
 * of Chinese and a letter of English are not said at the same rate.
 */
export declare const paceWarnings: (lines: string[], slots: number[], fps: number, pace: Pace | undefined) => Problem[];
/** A whole reading sped up more than this is heard as hurried. */
export declare const HEARD_TEMPO = 1.12;
/** A narration with more than this many times the characters the reference said in its beats is reported as a whole. */
export declare const NARRATION_OVERRUN = 1.1;
/**
 * The narration as a whole against the reference's pace, before anything is spoken: lines that each pass paceWarnings
 * can still add up to a reading longer than the reference, which is then sped up (heard above HEARD_TEMPO) or makes
 * the video longer. Sizing the words to the time is the fix that keeps a natural pace; one warning says by how much.
 */
export declare const narrationWarning: (lines: string[], slots: number[], fps: number, pace: Pace | undefined) => Problem[];
export interface Overrun {
    /** The lines as written, their beats' frames and the frames each was spoken in (0: not spoken). */
    lines: string[];
    slots: number[];
    spoken: number[];
    /** Frames of the reference and of the new video, and the speed the lines were spoken at. */
    reference: number;
    total: number;
    fps: number;
    speed?: number;
}
/** After speaking: one note per line spoken more than OVERRUN times as long as its beat, and a summary of the length. */
export declare const overrunNotes: (o: Overrun) => string[];
