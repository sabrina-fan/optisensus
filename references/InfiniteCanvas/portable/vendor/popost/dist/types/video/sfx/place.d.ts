import type { Resolved } from '../types';
import { type SfxCatalogue, type SfxSound } from './catalogue';
export type Density = 'low' | 'normal' | 'high';
export declare const DENSITIES: readonly Density[];
/**
 * The weakest cue (gain 0..1) that still sounds, the gap kept between effects (seconds), how far gains are scaled, and
 * how many effects may start within WINDOW_SECONDS.
 * The scenes' cues lie near 0.3 (ticks, typing), 0.45 (swish, draw, shimmer), 0.5 (whoosh, click) and 0.6-0.7 (pop,
 * glitch, impact): low keeps each shot's main move and the transitions, normal adds the lighter moves, high every tick.
 */
export declare const DENSITY: Readonly<Record<Density, {
    least: number;
    gap: number;
    scale: number;
    most: number;
}>>;
/** "most" effects at most start within this many seconds (the sound check warns past ten: sfx/levels.ts). */
export declare const WINDOW_SECONDS = 10;
/** Light arrives before sound: an effect meets its picture this many frames after it, never before. */
export declare const LAG_FRAMES = 1;
/** A repeated cue rotates through at most this many takes. */
export declare const TAKES = 3;
/** An event that may get a sound: its frame, its cue name, its weight, and where it comes from. */
export interface Candidate {
    frame: number;
    cue: string;
    gain: number;
    from: 'scene' | 'transition' | 'caption';
    what: string; /** How long the event lasts, when known (a transition, a typed line). */
    seconds?: number;
}
export interface Placed extends Candidate {
    at: number;
    sound: string;
    db: number;
    seconds: number;
}
export interface Skipped extends Candidate {
    why: 'quiet' | 'soft' | 'gap' | 'busy' | 'speech' | 'no-sound' | 'marked' | 'late';
    note?: string;
}
/** The cues of the scenes, as popost video scene cues lists them. */
export interface SceneCueIn {
    frame: number;
    cue: string;
    gain: number;
    segment: string;
    effect?: string;
}
/**
 * The candidates of a resolved project: the scenes' cues; each transition no scene cue already marks (within its
 * frames, with a cue of a move that sounds at the density: least is its weakest gain); the captions whose entrance types
 * or pops, when sounded names that cue ('type', 'pop').
 */
export declare const candidatesOf: (r: Resolved, cues: readonly SceneCueIn[], sounded: ReadonlySet<string>, least?: number) => {
    candidates: Candidate[];
    skipped: Skipped[];
};
/**
 * The takes of a cue name for a project: the catalogue's sounds of that cue that fit the length of the event (when it
 * is known and two or more do), else the softer half for a light cue and the louder half for a strong one (when that
 * leaves two or more to rotate); up to TAKES of them from a place the project's seed picks.
 */
export declare const takesOf: (cat: SfxCatalogue, cue: string, gain: number, seed: string, seconds?: number, preferred?: readonly SfxSound[]) => SfxSound[];
export interface PlanInput {
    fps: number;
    total: number;
    candidates: readonly Candidate[];
    /** Frames on which someone speaks (the voice-over's lines, the lines people say in clips). */
    speech: readonly (readonly [number, number])[];
    catalogue: SfxCatalogue;
    /** Keeps the choice of sounds the same for a project from one run to the next. */
    seed: string;
    density: Density;
    /** Sounds used before the catalogue's for their cue (--prefer reference). */
    preferred?: readonly SfxSound[];
}
/** The effects to place and the candidates left silent, each with why. */
export declare const planEffects: (o: PlanInput) => {
    placed: Placed[];
    skipped: Skipped[];
};
