/**
 * Example scenes with declared parameters: effects that are often drawn by hand and come out wrong (an object that leads
 * a reveal, a card that turns in depth, doors that fold, a wipe in streaks). Each is one HTML file of the Skill
 * (assets/video/examples/NAME.html), a scene like any other: it draws itself from the time given to render(seconds),
 * with no clock of its own and no randomness. Its parameters stand in the file as a JSON block (script
 * #popost-params): "params" declares each one (name, type, default, range or options, what it does) and "values" holds
 * what this copy sets. This module reads the block, checks values against it and writes a copy with them; a preview
 * renders the copy alone, as a one-shot project in a temporary directory, into one sheet of frames.
 */
import type { Runtime } from '../../runtime';
import type { Problem } from '../types';
export declare const EXAMPLES: readonly ["object-reveal", "card-flip", "folding-doors", "streak-wipe"];
export type ExampleName = (typeof EXAMPLES)[number];
export interface ExampleParam {
    name: string;
    /** text: any text of the scene (a headline, a number as written), up to maxLength characters. */
    type: 'number' | 'choice' | 'colour' | 'text';
    maxLength?: number;
    default: number | string;
    /** number: its range and its unit. */
    min?: number;
    max?: number;
    unit?: string;
    /** choice: what it may be. */
    options?: (number | string)[];
    what: string;
}
export interface SceneExample {
    name: string;
    about: string;
    params: ExampleParam[];
    html: string;
}
export declare class ExampleError extends Error {
    name: string;
}
export declare const exampleFile: (name: string) => string;
/** The catalogue of every example scene and effect of the Skill (references/video-effects.md is written from it). */
export declare const CATALOGUE_FILE = "assets/video/examples/catalogue.json";
/** One entry of the catalogue: an example scene with what it shows, what it needs and where its sounds belong. */
export interface CatalogueEntry {
    name: string;
    /** Its file in the Skill, from the Skill's root. */
    file: string;
    /** text, caption, transition, particles, 3d, background, chart, ui, logo, overlay, audio, camera, shape, cursor, card. */
    class: string;
    about: string;
    /** How long the example's own motion runs, in seconds. */
    seconds: number;
    /** The script files it loads (scene library names): gsap, motion, three. */
    libraries: string[];
    /** The font roles it links from the project (popost video scene font), when it links any. */
    fonts?: string[];
    params: string[];
    /** Its sound cues in seconds of the scene. */
    cues: {
        at: number;
        cue: string;
        gain: number;
    }[];
    /** Where it was ported from, when it was: "hyperframes:components/badge-pop". */
    source?: string;
    /** What stands in for material the original loaded (pictures, fonts, footage), when anything does. */
    placeholders?: string;
    tags?: string[];
}
export interface Catalogue {
    version: 1; /** Where the ported entries come from: the project, its commit, its licence, and how many items were found, ported and skipped. */
    source?: {
        project: string;
        url: string;
        commit: string;
        licence: string;
        copyright: string;
        found: number;
        ported: number;
        skipped: number;
    };
    entries: CatalogueEntry[];
    skipped?: {
        name: string;
        source: string;
        class: string;
        reason: string;
    }[];
}
export declare const readCatalogue: (rt: Runtime) => Promise<Catalogue>;
/**
 * The entries that match every word typed (in the name, the class, the tags or what it shows), the best first: a
 * word in the name counts most. No words: all of them.
 */
export declare const searchCatalogue: (c: Catalogue, words: string) => CatalogueEntry[];
/** An example of the Skill with its declared parameters: one of EXAMPLES, or any entry of the catalogue. */
export declare const readExample: (rt: Runtime, name: string) => Promise<SceneExample>;
export interface SetExample {
    html: string;
    values: Record<string, number | string>;
    problems: Problem[];
}
/**
 * A copy of an example with values set ("name=value" each) and the canvas size written in. values: every parameter as
 * the copy runs with it, the defaults included. A name the example does not declare, or a value outside its range, is a
 * problem and nothing is set.
 */
export declare const setExample: (ex: SceneExample, set: readonly string[], size?: [number, number]) => SetExample;
export interface PreviewOptions {
    /** The scene's HTML (a copy made by setExample, or any scene that needs no file of a project). */
    html: string;
    /** The sheet to write (a JPEG), how many seconds of the scene it covers and in how many frames. */
    out: string;
    seconds: number;
    frames: number;
    size: [number, number];
    /** The width of one frame on the sheet, in pixels. */
    tile?: number;
}
export declare const PREVIEW_FPS = 30;
/** The libraries (scene library names) a scene's HTML loads from ../lib/. */
export declare const librariesOf: (html: string) => string[];
/**
 * One sheet of frames of a scene on its own: a project of one shot is written into a temporary directory, rendered and
 * removed. The frames are spread evenly over the seconds asked for, the first and the last included, each with its time.
 */
export declare const previewScene: (rt: Runtime, o: PreviewOptions) => Promise<{
    file: string;
    seconds: number[];
    columns: number;
    rows: number;
}>;
