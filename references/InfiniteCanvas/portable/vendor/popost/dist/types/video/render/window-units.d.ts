/**
 * The windows of a render that show a person, as units a review must look at (render/units.ts): an item, a base its
 * fit crops, or a base under the opening its overlay leaves (project/check-subject.ts), whose use names a person as its
 * subject or whose file shows one of the cast. A shot sheet shows such a window small, among the rest of the frame,
 * and a person cut by it or pushed to its edge is easy to miss there; so each one is looked at close up, at its start,
 * middle and end and where it moves (the subject's keys, an opening that moves), before the render is delivered.
 * Windows of one file in a row (a window drawn as an item a frame) are one unit. The windows that must say more are
 * listed apart (check-subject.ts unplacedWindow): a cast person with no subject, or a clip no record speaks of that has
 * speech or sound and does not say whether it shows a person. check asks for it, and the render is not delivered
 * without it.
 */
import type { Runtime } from '../../runtime';
import type { FootageInfo, Project, Resolved } from '../types';
import { type PictureUnit } from './units';
export interface WindowReview {
    units: PictureUnit[];
    /** Windows (ids) that must say more of what they show: a cast person with no subject, a speaking clip with no person stated. */
    unplaced: string[];
}
/**
 * The person windows of a whole render as units, each with its moments and its box at each, and its state from the
 * keys of the render's frames (none kept: a state of this render only). facts: the footage of the project by material.
 */
export declare const personWindows: (rt: Runtime, root: string, project: Project, r: Resolved, facts: Readonly<Record<string, FootageInfo>>, keys?: readonly string[]) => Promise<WindowReview>;
