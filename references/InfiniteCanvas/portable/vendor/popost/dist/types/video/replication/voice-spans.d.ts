/** Strict speech metadata uses the audio track's local clock, independently of its timeline placement. */
import type { Problem, Project, Resolved } from '../types';
export declare const voiceSpanProblems: (project: Partial<Pick<Project, "tracks">>, resolved: Pick<Resolved, "audio" | "frames">) => Problem[];
