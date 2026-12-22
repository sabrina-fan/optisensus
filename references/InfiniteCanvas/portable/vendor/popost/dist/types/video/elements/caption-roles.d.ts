/** Visual caption corrections reuse OCR geometry and timing; they never invent a cue or alter a measured shot. */
import type { Measure, Problem } from '../types';
import type { TextTrack } from '../text/types';
import { type Elements } from './types';
export declare const captionHintProblems: (e: Elements, m: Measure, text?: TextTrack) => Problem[];
export declare const withCaptionRoles: (text: TextTrack, e: Elements, m: Measure) => TextTrack;
