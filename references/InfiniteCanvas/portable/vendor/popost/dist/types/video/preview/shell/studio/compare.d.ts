/**
 * Whether the Studio opens with the reference beside the video. A project that has a reference is a replication of
 * it, and opens with the comparison on (reference left, video right); one without opens with it off. Once the user
 * switches it by hand, that choice is kept for the project and wins the next time it is opened.
 *
 * The choices are one small map in localStorage (the 50 projects switched last). A project is known by its directory;
 * a host that serves many projects from changing directories names it instead: it puts a stable id of the project in
 * sessionStorage under PROJECT_KEY before the shell starts.
 */
import type { PreviewState } from '../../protocol';
export declare const COMPARE_KEY = "popost-studio-compare";
export declare const PROJECT_KEY = "popost-studio-project";
/** The comparison as the Studio opens: the user's own choice for this project, else on exactly when it has a reference. */
export declare const initialCompare: (s: PreviewState) => boolean;
/** Keeps the user's switch for this project, moved to the end of the map so that the oldest choices go first. */
export declare const rememberCompare: (s: PreviewState, on: boolean) => void;
