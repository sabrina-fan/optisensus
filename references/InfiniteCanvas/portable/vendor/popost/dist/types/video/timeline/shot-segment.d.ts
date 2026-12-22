/**
 * The segment of a project that holds a shot of its reference. A template fill names every segment after the first
 * reference shot it re-makes ("shot-05"), and a clip that plays on over several shots is one segment (retarget:
 * blocks), so shot 7 of the reference may lie inside "shot-05". A project whose segments are not all named so (made by
 * hand) has its shots where it always had them: shot k in segment k.
 */
import type { Project } from '../types';
/** The index of the segment that holds reference shot k (from 0); it may name no segment of a shorter project. */
export declare const segmentOfShot: (project: Pick<Project, "segments">, k: number) => number;
