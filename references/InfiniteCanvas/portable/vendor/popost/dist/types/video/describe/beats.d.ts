import type { Transcript } from '../speech/types';
import type { TextCue, TextTrack } from '../text/types';
import type { KindRange } from './speech-kind';
export interface Beat {
    /** Source frames: the beat lasts start .. end-1. */
    start: number;
    end: number;
    /** The caption's wording when shown; the recognised words when only said. */
    text: string;
    /** false: said with no caption on screen. */
    shown: boolean;
    /** true: its words were heard (a said caption, or speech). */
    said: boolean;
    /** 0..1. A said caption: the share of its words heard; a caption without speech: the reader's confidence; speech: the recogniser's. */
    confidence: number;
    /** 'on-camera': a visible person says its words (a dialogue beat). Absent: narration, or no confirmed kind. */
    speech?: 'on-camera';
}
export interface ReferenceBeats {
    /** The text track with roles that agree with the speech (rolesWithSpeech); undefined without text. */
    text?: TextTrack;
    beats: Beat[];
    /** The caption cues, in time order: the caption band is set from them. */
    captions: TextCue[];
}
/** A beat whose confidence is below this is marked unsure. */
export declare const UNSURE = 0.6;
export interface BeatOptions {
    text?: TextTrack;
    transcript?: Transcript;
    /** The source's frame count. */
    total: number;
    /** Frames at which the shots begin: speech beats are cut there (phrasesOf). */
    boundaries?: number[];
    /** The confirmed kinds of the speech (speech-kind.ts, kindRanges); without them every heard word is read as before. */
    kinds?: readonly KindRange[];
}
/** The beats of a reference from its text and its speech; with neither, no beats. */
export declare const referenceBeats: (o: BeatOptions) => ReferenceBeats;
/**
 * Seconds of speech in no beat, and how many words that is. Strictly, a word is in a beat when its middle is. With
 * tolerance (frames) the beats are widened by it, and with strays a word left out next to a shown beat (isStray) counts
 * as that caption's: the rules referenceBeats attributes words by.
 */
export declare const uncoveredSpeech: (beats: Pick<Beat, "start" | "end" | "shown">[], transcript: Transcript | undefined, o?: {
    tolerance?: number;
    strays?: boolean;
}) => {
    seconds: number;
    words: number;
};
/** The frames by which referenceBeats widens a caption when it decides which words it covers: half the text's sampling step. */
export declare const coverTolerance: (text: TextTrack | undefined) => number;
