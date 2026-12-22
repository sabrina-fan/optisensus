/**
 * checkLayout: the first check that measures the picture. Opens the project's page in Chrome, asks it for the layout
 * of every text item (runtime/contract.ts layout()) and turns text that does not fit its box into a Problem with one
 * fix: about how many characters fit, or the box that the text needs.
 */
import type { Runtime } from '../../runtime';
import type { Problem, ResolvedItem } from '../types';
import type { LayoutFact } from '../page/contract';
/** JSON paths of an item: where its text is (a track, or the cue of a caption track) and its box (the track's). */
export interface ItemPaths {
    text: string;
    box: string;
}
/** The Problem of one text that does not fit; canvas: the canvas size in pixels. */
export declare const overflowProblem: (item: ResolvedItem, fact: LayoutFact, at: ItemPaths, canvas: {
    width: number;
    height: number;
}) => Problem;
/**
 * Problems of text that does not fit its box, one per text item (a caption cue is one item). Builds and opens the page
 * (errors of the project are thrown, as by the renderer); a scene that does not load is a problem at its segment,
 * since nothing can be measured until it does. scale: the page's size; layout does not depend on it.
 */
export declare const checkLayout: (rt: Runtime, projectDir: string, opts?: {
    scale?: number;
}) => Promise<Problem[]>;
