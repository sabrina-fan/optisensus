/**
 * A scene opened in the renderer: does it load, does a script fail, does its content stay inside the canvas, do the
 * marked places hold their text, is anything drawn at all. The static rules (lint.ts) say what a scene may not do;
 * this says what this scene actually does. Every problem names the scene and gives one fix, because the one who
 * reads it is usually the model that wrote the scene.
 */
import type { Runtime } from '../../runtime';
import type { Problem, Resolved } from '../types';
/** The scene segments of a timeline: index, file, and the frames they are on; overlay: the scene is the overlay of a picture or footage base. */
export declare const sceneSegments: (r: Resolved) => {
    k: number;
    src: string;
    start: number;
    end: number;
    overlay?: true;
}[];
/** What the check measured of one scene segment. */
export interface SceneSummary {
    /** The segment as problems name it ("segments[3]"), its id, its scene file and its length in seconds. */
    at: string;
    id: string;
    scene: string;
    seconds: number;
    /** The frames of its three pictures: at a quarter, a half and three quarters of the shot. */
    frames: number[];
    /**
     * The share of the half-way picture that stands out from its ground, 0..1 (measure/fill.ts), the boxes of the video
     * and image items over the scene counted whole; absent when it was not read.
     */
    fill?: number;
    /** The video and image items laid over the scene in the half-way picture: how many, and the share of the canvas they cover, 0..1; absent when none is. */
    items?: {
        count: number;
        cover: number;
    };
    /** How many sound cues the scene declares (popost video scene cues lists them in the project's time); absent when none. */
    cues?: number;
    /** The same share of the middle of the reference shot it re-creates, from the project's record (template/facts.ts); absent without one. */
    referenceFill?: number;
    /** With options.shotsDir: the three pictures' files there, as typed, in the order of frames. */
    pictures?: string[];
}
export interface SceneCheck {
    problems: Problem[];
    /** Screenshots (PNG) of every scene at a quarter, a half and three quarters of its time, for whoever wants to look. */
    shots: {
        k: number;
        frame: number;
        png: Buffer;
    }[];
    scenes: SceneSummary[];
}
export interface SceneCheckOptions {
    /** The directory the pictures are kept in, as typed (scene check --shots): a warning names the picture to open. */
    shotsDir?: string;
    /** Texts that count as sources besides the project's files (scene write gives the customer's brief). */
    sources?: readonly string[];
}
/** The file name of a kept picture: the segment, numbered from 1 as the shots are, and the frame. */
export declare const shotFileName: (k: number, frame: number) => string;
/**
 * Checks every scene of a project (or only those of the segments named). Problems of the project itself come first:
 * with one of those nothing is opened. projectDir: as the user typed it.
 */
export declare const checkScenes: (rt: Runtime, projectDir: string, only?: number[], o?: SceneCheckOptions) => Promise<SceneCheck>;
