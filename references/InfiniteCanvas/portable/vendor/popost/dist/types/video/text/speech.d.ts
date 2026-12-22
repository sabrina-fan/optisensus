import type { SpokenWord, Transcript } from '../speech/types';
import type { TextTrack } from './types';
/**
 * A line is said when at least this share of its words is heard while it is on screen. Measured on 7 development
 * cases (2026-11-20): the 152 lines that end as captions score 0.44 to 1 (91 of them 0.9 or more; a misheard name or a
 * reader's slip costs a little), the 53 other lines in the caption band at most 0.33 (42 of them under 0.1).
 */
export declare const SAID = 0.4;
/**
 * The share of a line's words that were heard: the larger of the aligner's share of tokens heard as written (src/align)
 * and the closeness of its letters to what was heard. Both sides are folded (fold.ts) first.
 */
export declare const saidShare: (line: string, heard: SpokenWord[]) => number;
/** The track with roles that agree with the transcript; the same track when there is no speech. Applying it twice changes nothing. */
export declare const rolesWithSpeech: (track: TextTrack, transcript: Transcript | undefined) => TextTrack;
