/**
 * A model writes the scene of one shot. It is shown frames of the reference shot, the texts a reader found in it,
 * the customer's brief and the contract of a scene (references/video-scenes.md, in short), and answers with one HTML
 * file. The program checks the file (the static rules, then opened in the renderer) and sends the problems back; when
 * it passes, the model is shown frames of its own scene beside the reference's and corrects what differs most.
 * The loop is the same for a strong and a weak model; only the number of turns it takes differs.
 */
import type { Runtime } from '../../runtime';
import type { Model, ModelUsage } from '../plan/model';
import type { Problem } from '../types';
/** A text of the reference inside the shot: when it is on screen (seconds from the start of the shot) and where. */
export interface SceneText {
    text: string;
    from: number;
    to: number;
    box: number[];
    role?: string;
}
export interface WriteSceneOptions {
    /** The project directory, as the user typed it (against rt.cwd). */
    projectDir: string;
    /** Index of the segment whose scene is written, and the scene's path in the project. */
    segment: number;
    file: string;
    canvas: {
        width: number;
        height: number;
        fps: number;
    };
    /** Frames of the segment. */
    frames: number;
    /** The reference video and the seconds of this shot in it. */
    reference: {
        video: string;
        start: number;
        end: number;
    };
    brief: string;
    model: Model;
    texts?: SceneText[];
    /** The project carries this library as lib/gsap.min.js: the prompt says how a scene uses it. */
    library?: 'gsap';
    /** A scene already written for this video: this one keeps its look (colours, type, characters). */
    earlier?: {
        file: string;
        html: string;
    };
    /** Answers allowed until the check has no error, each time the scene is (re)written. Default 3. */
    attempts?: number;
    /** Times the model is shown its own frames beside the reference's. Default 1. */
    rounds?: number;
    /** Reference frames shown. Default 6. */
    pictures?: number;
    onStep?: (what: string) => void;
}
export interface SceneStep {
    kind: 'write' | 'repair' | 'review';
    ms: number;
    usage?: ModelUsage;
    errors: number;
    warnings: number;
    problems: string[];
}
export interface WriteSceneResult {
    file: string;
    passed: boolean;
    steps: SceneStep[];
    problems: Problem[];
}
/** The HTML file of an answer: the fenced block, or the page itself when the model left the fence out. */
export declare const extractHtml: (answer: string) => string | undefined;
export declare const writeScene: (rt: Runtime, o: WriteSceneOptions & {
    start: number;
}) => Promise<WriteSceneResult>;
