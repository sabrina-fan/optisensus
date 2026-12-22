/**
 * Turns zod issues into Problems (a JSON path, a message, the allowed values and one fix) and finds unknown fields.
 */
import type { core } from 'zod';
import type { Problem } from '../types';
type Issue = core.$ZodIssue;
type Key = PropertyKey;
/** "tracks[2].during.segment" from ['tracks', 2, 'during', 'segment']; the root is "(root)". */
export declare const pathText: (path: readonly Key[]) => string;
export declare const issueProblems: (issues: readonly Issue[]) => Problem[];
/** The allowed field names of every object in a project, taken from the schema. */
export interface KeyTable {
    root: string[];
    canvas: string[];
    material: string[];
    segment: string[];
    follow: string[];
    transition: string[];
    camera: string[];
    move: string[];
    windowMove: string[];
    gradient: string[];
    stop: string[];
    base: {
        material: string[];
        color: string[];
        scene: string[];
    };
    overlay: string[];
    subject: string[];
    subjectKey: string[];
    motion: string[];
    span: string[];
    style: string[];
    stroke: string[];
    background: string[];
    shadow: string[];
    textSpan: string[];
    border: string[];
    loop: string[];
    cue: string[];
    spoken: string[];
    past: string[];
    tracks: Record<string, string[]>;
}
/** Warnings for fields the schema does not know (zod strips them silently). */
export declare const unknownKeyProblems: (json: unknown, t: KeyTable) => Problem[];
export {};
