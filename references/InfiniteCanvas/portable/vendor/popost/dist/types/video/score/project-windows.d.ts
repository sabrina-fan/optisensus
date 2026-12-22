/**
 * Where a render of a project has the change into each reference shot: from its segments, not from measuring the
 * render again. A segment's number in its id (shot-03) names the reference shot it re-makes; else, when the counts are
 * equal, they pair in order. A transition leads into its segment from its first mixed frame; no transition is a cut
 * at the segment's start. Undefined when the project cannot say (the caller then maps by share of the length).
 */
import type { Project } from '../types';
import type { Window } from './shot-transition';
export declare const changeWindows: (project: Pick<Project, "segments" | "canvas">, shots: number, videoSeconds: number) => (Window | undefined)[] | undefined;
