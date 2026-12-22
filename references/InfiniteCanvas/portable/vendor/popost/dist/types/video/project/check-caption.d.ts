/**
 * Checks of caption tracks: every cue's span and text, its length against the track's entrance and exit, the spans
 * of its text, and the cues' order (in time, not overlapping: one box shows one caption at a time). A track that
 * follows the words: the sound it follows, and each cue's text against the words spoken during it. Every track: its
 * cues against where their words are heard in the whole video (the voice and the speaking clips).
 */
import type { CaptionTrack, Problem } from '../types';
import { type CheckContext } from './check-common';
export declare const checkCaption: (check: CheckContext, t: CaptionTrack, i: number) => Problem[];
