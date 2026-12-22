import type { Runtime } from '../../runtime';
import type { Box, Canvas, Measure, Project, Unrecovered } from '../types';
import type { TextTrack } from '../text/types';
import { type ReadingExtras } from '../elements/main';
import type { DroppedShot, SourceKind, TemplatePackage } from './types';
/** The record's file in the project directory, beside reference.measure.json. */
export declare const FACTS_FILE = "reference.facts.json";
export declare const FACTS_FORMAT = "popost-video-reference-facts";
export declare const FACTS_VERSION = 1;
export interface ShotFacts extends ReadingExtras {
    /** The shot's place in the template, from 0, and the id of the segment template fill made of it. */
    index: number;
    segment: string;
    /** Its length in frames on the template's clock, the reference's (a spoken fill may make the segment longer). */
    frames: number;
    /** What filled it in the reference, and what it most likely is with the facts it rests on (describe/kind.ts), when they said. */
    source: SourceKind;
    looks?: string;
    /** The share of its middle picture that is not ground, 0..1 (measure/fill.ts), when describe measured it. */
    fill?: number;
    /** The text the reference showed in it, each line once; absent when no reader read the reference's text. */
    text?: string[];
    /**
     * What the reading of the frames said (template.json elements): the layout, whether it is full-frame footage or a
     * designed picture, and an effect of its own into the shot, with the picture of its frames (from the project
     * directory), which scene draws it ("this" segment's or the one "before") and its length in frames.
     */
    layout?: string;
    frame?: 'full' | 'designed';
    effect?: {
        description: string;
        picture?: string;
        by: 'this' | 'before';
        frames: number;
    };
    /** A line the reference says on camera begins in this shot (its beat's speech kind): footage shown in it may show the speaker. */
    speech?: 'on-camera';
}
export interface ReferenceFacts {
    format: typeof FACTS_FORMAT;
    version: typeof FACTS_VERSION;
    /** The template: its directory from the project directory, its name, and where it came from (a label and the hash of its measurement). */
    template: {
        dir?: string;
        name: string;
        label: string;
        measure: string;
        fingerprint?: string;
    };
    canvas: Canvas;
    /** The caption band, the font size of its letters, and the reference's caption lines (their centre and height), fractions of the canvas. */
    captions?: {
        box: Box;
        style: {
            size?: number;
        };
        line: {
            centre: number;
            size: number;
        };
    };
    shots: ShotFacts[];
    /** The words of the reference's platform and author layers (a watermark, an account line), which a re-make never shows. */
    dropped?: string[];
    /** Whole trailing platform shots intentionally omitted by the template, on the original reference clock. */
    omittedShots?: DroppedShot[];
    /** What was not recovered of the reference (the template's list), for compare and the delivery notes. */
    unrecovered?: Unrecovered[];
}
/**
 * The on-screen text of a described reference by shot: each cue goes to the shot it is on screen longest in, each line
 * once per shot, in the order the cues appeared. For template save (reference-text.json).
 */
export declare const shotTexts: (m: Measure, text: TextTrack) => string[][];
/** The record of a template for the project template fill made of it in projectDir. */
export declare const factsOf: (rt: Runtime, pkg: TemplatePackage, project: Project, projectDir: string) => ReferenceFacts;
/** Writes the record of a template into the project directory. */
export declare const writeFacts: (rt: Runtime, pkg: TemplatePackage, project: Project, projectDir: string) => Promise<void>;
/** The record of a project (projectDir absolute), or undefined when it has none or the file is not one. */
export declare const readFacts: (rt: Runtime, projectDir: string) => Promise<ReferenceFacts | undefined>;
/** The reference's lines with the shot each was on screen in: what the new video must not repeat as its own. */
export declare const referenceLines: (f: ReferenceFacts | undefined) => {
    shot: number;
    text: string;
}[];
