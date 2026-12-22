/**
 * A model writes the scene of every scene segment of a project, one shot at a time, from frames of the reference at
 * the segment's own time (author.ts writes one). Scenes not written yet get a placeholder first, so that the project
 * opens while the others are written; the first scene that passes is shown to the later ones, so that the video keeps
 * one look. Prints nothing: progress goes to onStep, the outcome is returned.
 */
import type { Runtime } from '../../runtime';
import type { Model } from '../plan/model';
import type { Problem } from '../types';
import { type SceneText, type WriteSceneResult } from './author';
/** What stands in for a scene that is not written yet, so that the project opens while the others are written. */
export declare const PLACEHOLDER = "<!doctype html><html><head><meta charset=\"utf-8\"><!-- placeholder: scene write has not written this scene yet --><style>html,body{margin:0;width:100%;height:100%;background:#000}</style></head><body><div></div></body></html>\n";
export interface WriteScenesOptions {
    /** The project directory and the reference video, as the user typed them (against rt.cwd). */
    projectDir: string;
    reference: string;
    /** The customer's brief: the new subject. */
    brief: string;
    model: Model;
    /** Texts a reader found in the reference, in seconds of the reference. */
    texts?: SceneText[];
    /** Indexes (from 0) of the segments to write; the others keep their scene. Default: every scene segment. */
    only?: number[];
    /** Seconds of the reference where the project starts. Default 0. */
    offset?: number;
    attempts?: number;
    rounds?: number;
    /** Progress, for a person watching: the segment started, and each answer asked for. */
    onStep?: (what: string) => void;
}
export interface WrittenScene extends WriteSceneResult {
    /** Index of the segment (from 0). */
    segment: number;
}
export interface WriteScenesResult {
    /** The scenes written, in order. */
    scenes: WrittenScene[];
    /** The project's problems that kept anything from being written, or its errors once every scene passed. */
    problems: Problem[];
}
export declare const writeScenes: (rt: Runtime, o: WriteScenesOptions) => Promise<WriteScenesResult>;
