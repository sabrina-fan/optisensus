import type { SceneText } from '../page/contract';
import type { Repeat } from './copied';
import type { Figure } from './numbers';
import type { Problem } from '../types';
/** A shot as the findings name it: its index and id, its scene file and its length. */
/** A scene segment as the findings name it; overlay: the scene is the overlay of its picture or footage base. */
export interface Shot {
    k: number;
    id: string;
    src: string;
    seconds: number;
    overlay?: true;
}
/** Below this share of the picture that is not ground, a shot that shows little text is nearly empty. */
export declare const EMPTY_FILL = 0.02;
/** Fewer visible characters than this (spaces left out) is little text. */
export declare const FEW_CHARACTERS = 6;
/** Seconds a text needs on screen to be read, at least; a shorter stay is fine when it is half the shot or more. */
export declare const READING = 1.5;
/**
 * The second of a shot by which a text must be visible so that it stays long enough: half the shot or READING
 * seconds, whichever is less. A list whose items arrive with the voice over a long shot is fine as long as the last
 * item stays READING seconds; in a short shot a text must be there by the middle.
 */
export declare const readBy: (seconds: number) => number;
/**
 * Texts visible in the shot's last frame that were not visible half-way through it (by element): the cheap first
 * filter, since only those can arrive too late (readBy is never before the middle).
 */
export declare const lateTexts: (half: readonly SceneText[], end: readonly SceneText[]) => SceneText[];
/** The texts of the list that are not visible in the frame given (by element). */
export declare const unseenIn: (texts: readonly SceneText[], frame: readonly SceneText[]) => SceneText[];
/**
 * A warning for texts that were not visible yet at readBy, so that they stay on screen less than half the shot and
 * less than READING seconds. seen: for each, the second of the shot from which it was seen (the first of the frames
 * sampled after readBy that shows it); it stays from then to the end of the shot.
 */
export declare const lateProblem: (shot: Shot, late: readonly {
    text: string;
    seen: number;
}[], picture: string) => Problem | undefined;
/**
 * Texts a shot never shows (neither half-way nor at its end) that the same scene file shows in a longer segment: an
 * entrance timed for the longer shot starts after the shorter one has ended.
 */
export declare const unseenProblem: (shot: Shot, mine: readonly SceneText[], longer: Shot, theirs: readonly SceneText[], picture: string) => Problem | undefined;
/** Visible characters of the texts, spaces left out (a text inside another is counted with it). */
export declare const visibleCharacters: (texts: readonly SceneText[]) => number;
/** A warning for a half-way picture that is nearly all ground and shows little text; undefined otherwise. items: the clips and pictures over the scene, counted in fill. */
export declare const emptyProblem: (shot: Shot, fill: number, characters: number, picture: string, items?: number) => Problem | undefined;
/** A scene at most this share of its reference shot's fill ... */
export declare const EMPTIER = 0.5;
/** ... and at least this much of the picture below it is far emptier than its shot. */
export declare const EMPTIER_GAP = 0.1;
/**
 * A warning for a half-way picture far emptier than the middle of the reference shot the segment re-creates (the same
 * measure, read by describe from the reference); undefined otherwise. reference.shot counts from 0; items: the clips
 * and pictures over the scene, counted in fill.
 */
export declare const emptierProblem: (shot: Shot, fill: number, reference: {
    shot: number;
    fill: number;
}, picture: string, items?: number) => Problem | undefined;
/** The sentence every warning about the reference's content ends with. */
export declare const REFERENCE_CONTENT = "this is the reference's content; show what the sources of this video say";
/** A warning for the reference's words or numbers that a scene shows. */
export declare const sceneRepeatsProblem: (shot: Shot, repeats: readonly Repeat[], picture: string) => Problem | undefined;
/** A warning for the reference's words or numbers that a caption or a text item (noun) shows. */
export declare const textRepeatsProblem: (place: string, noun: string, text: string, id: string, repeats: readonly Repeat[]) => Problem | undefined;
/** A warning for numbers a scene shows that no file of the project holds. none: the project holds no text file at all. */
export declare const sceneNumbersProblem: (shot: Shot, figures: readonly Figure[], picture: string, none: boolean) => Problem | undefined;
/** A warning for numbers a caption or a text item (noun) shows that no file of the project holds. */
export declare const textNumbersProblem: (place: string, noun: string, text: string, id: string, figures: readonly Figure[], none: boolean) => Problem | undefined;
