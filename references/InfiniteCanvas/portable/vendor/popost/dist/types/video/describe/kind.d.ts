import type { ShotMeasure } from '../types';
import type { TextCue } from '../text/types';
export type ShotKind = 'page' | 'design' | 'filmed';
/** The words the documents use for each kind. */
export declare const KIND_WORDS: Readonly<Record<ShotKind, string>>;
export interface ShotLooks {
    kind: ShotKind;
    facts: string[];
}
/**
 * Whether a cue is on screen in a shot: it overlaps the shot by more than half a reading step. A cue's edges are put
 * half a step out from the frames that read it, so a title that appears at a cut would otherwise reach into the shot
 * before it, and a card's title be listed on the recording before the card. step: the text track's (0: any overlap).
 */
export declare const shownIn: (c: {
    start: number;
    end: number;
}, s: {
    start: number;
    end: number;
}, step?: number) => boolean;
/**
 * What a shot most likely is, with the facts it rests on; undefined when the facts do not say. cues: the text read
 * from the video with its roles (undefined when no text was read: the text facts are then unknown, not absent). step:
 * the track's reading step, so that a cue counts only in the shots it is really in (shownIn).
 */
export declare const shotLooks: (s: ShotMeasure, cues: readonly TextCue[] | undefined, step?: number) => ShotLooks | undefined;
/** The line shots/NN.md and the template's card give: what the shot most likely is, and why. */
export declare const looksText: (l: ShotLooks) => string;
