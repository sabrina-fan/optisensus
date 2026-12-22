import type { Box, Problem, Project } from '../types';
import type { ReadingFacts } from './findings';
/** The reading's main picture covering this share of the frame or more must have a picture of the new subject in the re-make. */
export declare const NO_PICTURE_AT = 0.4;
/** A main picture smaller than this share of the frame is a detail, not compared. */
export declare const MAIN_MIN = 0.1;
/** The re-make's main picture covers less than this times, or more than the inverse times, the reference's share. */
export declare const SIZE_RATIO = 0.5;
/** Its centre is farther than this (a share of the frame) from the reference's. */
export declare const CENTRE_OFF = 0.25;
/** The screen helper (lib/popost-screen.js) draws a page, full frame or in a window; a scene that loads it shows a picture. */
export declare const usesScreenHelper: (html: string) => boolean;
/** The window the helper is given, read from the scene's own CSS when it is plain pixels (popostScreen('#window', ...)); undefined when not. */
export declare const screenBox: (html: string) => Box | undefined;
/** What a scene's HTML shows of the project's pictures: any, whether one is a clip, and whether every one is a still. */
export interface ScenePictures {
    any: boolean;
    video: boolean;
}
/** The pictures a scene's HTML shows: <img>, <picture> and <source>, <video>, and CSS url(...) of the project (an inline SVG is not one). */
export declare const scenePictures: (html: string) => ScenePictures;
/** The box of a fill's item: where its window rests longest when it moves (presets/window.ts), else its box. */
export declare const writtenBox: (i: Record<string, unknown>) => Box;
/** The warnings about the main picture of each shot of a fill; scenes: the scene files read (raw HTML). */
export declare const sizeFillProblems: (rf: ReadingFacts, fill: {
    shots: unknown[];
}, scenes: ReadonlyMap<string, string>) => Problem[];
/** The same for a project, from each segment's base and its picture and video tracks. */
export declare const sizeProjectProblems: (rf: ReadingFacts, project: Project, scenes: ReadonlyMap<string, string>) => Problem[];
export declare const motionFillProblems: (rf: ReadingFacts, fill: {
    shots: unknown[];
}, scenes: ReadonlyMap<string, string>) => Problem[];
export declare const motionProjectProblems: (rf: ReadingFacts, project: Project, scenes: ReadonlyMap<string, string>) => Problem[];
