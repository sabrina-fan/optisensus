/**
 * What can be said about a scene's HTML without opening it: the rules that keep a scene on the engine's clock,
 * reproducible, and inside the project. A scene is written by a model at run time, so every rule comes with the
 * reason and one fix. Text only: this file runs anywhere.
 */
import type { Problem } from '../types';
export declare const MAX_SCENE_BYTES: number;
/** The names a scene marks for new content: every data-slot="name" of its source, in order, once each. */
export declare const slotNames: (html: string) => string[];
/** The places on <img> elements: their slot takes a picture path, relative to the scene file, not a text. */
export declare const pictureSlotNames: (html: string) => string[];
/** Slot values a project gives that the scene has no place for. */
export declare const slotProblems: (html: string, slots: Record<string, string> | undefined, at: string) => Problem[];
/** Problems of a scene's source. at: where to report them (the scene's path in the project). */
export declare const lintScene: (html: string, at: string) => Problem[];
