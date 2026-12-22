/**
 * Project -> Resolved: absolute frames for segments, transitions, items and audio, every default filled in.
 * The frame conventions are those in the header of types.ts.
 */
import type { FootageInfo, Material, Project, Resolved, ResolvedTransition, TransitionSpec } from '../types';
import { type WordsTable } from './words';
export { resolveMotion } from './items';
export type { WordsTable } from './words';
/** What the build step read from each video material's file, by material id (types.ts FootageInfo). */
export type FootageTable = Readonly<Record<string, FootageInfo>>;
/** A material's file as a URL path relative to the project directory ("assets/a.webp"). */
export declare const materialSrc: (m: Material | undefined) => string;
export declare const resolveTransition: (spec: TransitionSpec | undefined, boundary: number, fps: number) => ResolvedTransition | undefined;
/**
 * Resolves a project that passed check; throws an Error listing the problems of one that would not. footage: what
 * the build step read from each video material's file (needed when the project shows a video material). words: what
 * it read from each words file (needed for phrase spans and captions that follow the words; compile/words.ts). The
 * frame pictures' directory is not known here; the build step adds it (compile/footage.ts).
 */
export declare const resolve: (project: Project, footage?: FootageTable, words?: WordsTable) => Resolved;
