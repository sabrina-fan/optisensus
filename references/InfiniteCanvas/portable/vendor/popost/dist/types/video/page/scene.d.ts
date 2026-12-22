/**
 * A scene base in the page: an iframe that shows the scene's HTML file, held on the engine's clock. Every animation
 * of the scene's document is paused when the page is prepared and kept in a list (an animation that has ended drops
 * out of document.getAnimations(), and could not be taken back to an earlier frame otherwise). applyFrame sets all
 * of them to the frame's time and calls the scene's own render(seconds, fps) when it has one. Nothing of a scene is
 * drawn before a frame shows it.
 * A scene may also hand over timelines: anything that can be paused and taken to a time in seconds (seek or time),
 * as the timelines of animation libraries can. They are given as window.__popostScene.timeline, or under
 * window.__timelines (an object of timelines, a convention other tools use). The engine knows no library by name;
 * a scene brings its own as a script file of the project.
 * An overlay (a scene over a picture or footage base) is held the same way and is also given its base's clock
 * (FootageClock) on every frame: as window.__popostScene.footage, and as the third argument of its render.
 */
import type { FootageClock } from '../types';
import type { SceneFailure } from './contract';
export interface SceneNode {
    frame: HTMLIFrameElement;
    /** The index of the segment whose base it is: a failure names it, since several segments may show one file. */
    segment: number;
    /** Loaded on demand by preview; full rendering still prepares every scene. */
    source?: string;
    ready?: Promise<void>;
    /** Every animation the scene's document had when it was prepared, and any found later. */
    animations: Animation[];
    /** Effective animation times at the previous seek, including their final resting values. */
    clock?: string;
    /** New content for the places the scene marks with data-slot. */
    slots?: Record<string, string>;
    /** The overlay of a picture or video base, not a scene base: drawn above the picture, given its clock. */
    overlay?: true;
}
/** What prepare() rejects with when scenes did not load: every failure, so that each is reported at its own segment. */
export declare class SceneLoadError extends Error {
    name: string;
    readonly failures: SceneFailure[];
    constructor(failures: SceneFailure[]);
}
export declare const prepareScene: (scene: SceneNode) => Promise<void>;
/**
 * Puts the scene at its segment time. A changed clock must be captured even when it just reached its resting
 * value; later identical resting frames can be reused. A scene that draws itself always needs a capture. footage: an
 * overlay's clock of its base, set on the scene's window before anything else and given to its render.
 */
export declare const seekScene: (scene: SceneNode, seconds: number, fps: number, footage?: FootageClock) => boolean;
