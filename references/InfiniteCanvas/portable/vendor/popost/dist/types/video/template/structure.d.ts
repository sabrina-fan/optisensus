/**
 * The structure of a template: read from a measured reference (templateFrom), and turned back into the inputs a
 * retarget takes (retargetInputs), so that a filled template goes through the same code as a retarget and there is one
 * implementation of the timing. structureMeasure is the template's own structure as a measurement, on any clock a
 * fill ends up with, for scoring a render of the fill.
 */
import { type ReferenceBeats } from '../describe/beats';
import type { KindRange } from '../describe/speech-kind';
import type { Inset } from '../describe/inset';
import type { Transcript } from '../speech/types';
import type { Measure, ShotMeasure } from '../types';
import type { Band } from './capacity';
import type { TextTrack } from '../text/types';
import { type SourceKind, type Template, type TemplateTransition } from './types';
export declare const sourceKindOf: (s: ShotMeasure, m: Measure) => {
    kind: SourceKind;
    change: number;
};
/** The beats of a described reference (src/describe/beats.ts), in its own frames: what templateFrom, slots and the card share. */
export declare const sourceBeats: (m: Measure, text: TextTrack | undefined, transcript: Transcript | undefined, kinds?: readonly KindRange[]) => ReferenceBeats;
/** The template of a measured reference (and its on-screen text and speech, and the frame around its content, when they were read). */
export declare const templateFrom: (o: {
    measure: Measure;
    fps?: number;
    text?: TextTrack;
    transcript?: Transcript;
    inset?: Inset;
    name: string;
    label: string;
    hash: string;
    kinds?: readonly KindRange[];
}) => Template;
/** Where each shot starts on the template's clock. */
export declare const startsOf: (t: Template) => number[];
/**
 * Where each shot starts in a fill: the template's starts, except that the cut into a shot whose change is an effect
 * of its own (TemplateShot.effect) moves so that the scene drawing it covers the whole effect: back to the effect's
 * first frame when the shot's own scene draws it, on to the frame after its last when the scene of the shot before
 * runs on over it. Every shot keeps a frame at least.
 */
export declare const fillStarts: (t: Template) => number[];
/** The shots' lengths in a fill (fillStarts). */
export declare const fillLengths: (t: Template) => number[];
/** Frames of the transition into shot k as a fill gets it: retarget's rule (at least 2, at most the shorter shot). */
export declare const transitionFrames: (spec: TemplateTransition | undefined, room: number) => number;
/**
 * The inputs retarget takes, rebuilt from the template. The measurement has the template's shots and its transitions
 * at their measured length (retarget limits them by the shots around them, as it does for a reference). The beats are
 * given as they are; the caption cues are the shown beats, each a line of zero height at the source's median centre
 * with the source's median size, so that retarget derives exactly the band it derived from the reference. The places
 * of laid-on words are title cues without words, each inside its shot, so that retarget finds the same places.
 */
export declare const retargetInputs: (t: Template) => {
    measure: Measure;
    text?: TextTrack;
    beats?: {
        start: number;
        end: number;
        shown: boolean;
        speech?: "on-camera";
    }[];
};
/**
 * The template's own structure as a perfect measurement would read a render of a fill: the shots and transitions the
 * template says, on the clock the fill ends up with (clock.map moves a template frame, as the speech re-flow does).
 */
export declare const structureMeasure: (t: Template, clock?: {
    map: (frame: number) => number;
    total: number;
}) => Measure;
/** Frames a footage fill of shot k must supply from its "in" at speed 1: the shot, and the part of the transition out of it in which it is still seen. */
export declare const footageNeed: (t: Template, k: number, lengths?: number[]) => number;
/**
 * How a card fill is laid out on this template's canvas, asked of retarget itself: a card with a dozen lines in the
 * first shot long enough for one. Returns the box and style of its title and of a line, and how many lines stay on
 * the canvas; undefined when retarget makes no cards.
 */
export declare const cardLayout: (t: Template) => {
    title: Band;
    line: Band;
    lines: number;
} | undefined;
