/**
 * The clips and pictures a project lays over a scene (its video and image items, "Footage inside a scene" in
 * video-scenes.md), as the scene check sees them. The page draws them over the scene, so they are in the check's
 * pictures, but footage shades smoothly into the frame it sits in, as photographs do, and the measure of what stands
 * out from the ground (measure/fill.ts) would grow the ground into it. They are what the shot shows, so the check counts
 * their boxes as standing out whatever their pixels. Pure.
 */
import { type Region } from '../measure/fill';
import type { Resolved, ResolvedItem } from '../types';
/**
 * Where a video or image item is on frame n, in fractions of the canvas: its box with its motion's clip, scale and
 * offset (its rotation left out), its corners or its ellipse; undefined when it is not on screen there or too faint.
 */
export declare const itemRegion: (r: Resolved, item: ResolvedItem, n: number) => Region | undefined;
/** The share of a canvas width x height that the regions cover together, 0..1, sampled on a grid. */
export declare const coverOf: (regions: readonly Region[], width: number, height: number) => number;
/** The video and image items on screen on frame n: where each is, how many, and the share of the canvas they cover. */
export interface ItemsOver {
    regions: Region[];
    count: number;
    cover: number;
}
export declare const itemsOver: (r: Resolved, n: number) => ItemsOver;
