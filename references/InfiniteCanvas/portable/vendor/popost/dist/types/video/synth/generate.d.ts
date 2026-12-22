/**
 * Random projects inside the preset vocabulary, for the synthetic round trip: the project is the truth, its render is
 * what the measurement has to read back. Everything is driven by one seed, so a case can be rebuilt from its number.
 */
import type { MotionPreset, Project, TransitionKind } from '../types';
/** mulberry32: a small seeded generator. The same seed gives the same sequence on every machine. */
export declare const rng: (seed: number) => {
    next: () => number;
    int: (lo: number, hi: number) => number;
    pick: <T>(xs: readonly T[]) => T;
    chance: (p: number) => boolean;
};
export type Rng = ReturnType<typeof rng>;
export interface SynthOptions {
    seed: number;
    width?: number;
    height?: number;
    fps?: number;
    /** Number of segments. Default 3 to 5. */
    segments?: number;
    /** Which transition kinds may be drawn. Default: every kind. */
    transitions?: readonly TransitionKind[];
    /** Which entrance presets may be drawn. Default: every preset. */
    motions?: readonly MotionPreset[];
    /** Share of segments whose base is a picture (the rest are flat colours). Default 0.6. */
    pictureShare?: number;
    /** Items per segment, at most. Default 2. */
    maxItems?: number;
    /** Share of picture segments that get a camera move. Default 0.4. */
    cameraShare?: number;
    /**
     * Features that later versions of the format added. They are opt-in, so that a seed keeps giving the project it
     * always gave: 'sides' draws one-sided transitions with a strength, 'moves' draws camera moves with keyframes.
     */
    features?: readonly ('sides' | 'moves')[];
}
export interface SynthCase {
    seed: number;
    project: Project;
    /** Pictures the project refers to, to be generated before rendering: file (relative to the project) and a recipe. */
    pictures: {
        file: string;
        recipe: PictureRecipe;
    }[];
}
/** A picture made by ffmpeg from a lavfi source, so no binary is ever stored. */
export interface PictureRecipe {
    source: 'mandelbrot' | 'testsrc2' | 'cellauto' | 'gradients' | 'smptebars' | 'life';
    seed: number;
    hue: number;
}
/** One random project. Segments are long enough (2.5 to 4 seconds) that entrances, exits and transitions do not touch. */
export declare const synthCase: (options: SynthOptions) => SynthCase;
