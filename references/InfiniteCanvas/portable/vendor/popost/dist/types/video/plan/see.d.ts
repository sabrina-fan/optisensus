/**
 * What each shot of a reference shows, in one sentence, read from a few of its frames by a model that reads
 * pictures. The measurements say when a shot starts and how it moves; they do not say that it is a woman by a car
 * holding up a coat. Without this the notes were written by a person, and a plan for a selling video cannot be
 * written from structure alone.
 * Frames go to the model as small JPEGs inside the request; nothing is uploaded anywhere else.
 */
import type { Runtime } from '../../runtime';
import type { Problem } from '../types';
import type { Model, ModelUsage } from './model';
export interface SeeOptions {
    video: string;
    /** The shots, in seconds of the video. */
    shots: {
        start: number;
        end: number;
    }[];
    model: Model;
    /** Frames looked at in each shot (spread over it). Default 3. */
    framesPerShot?: number;
    /** The longer side of a frame in pixels. Default 384: enough to say what is there, and small to send. */
    maxSide?: number;
    /** Shots in one request. Default 6. */
    batch?: number;
}
export interface SeeResult {
    notes: string[];
    problems: Problem[];
    usage: ModelUsage;
    requests: number;
}
/** The frames and pictures for a model live in scene/pictures.ts, shared with the scene writer. */
export { lookTimes, pictureUrl, pngUrl } from '../scene/pictures';
/** One sentence per shot. A batch the model could not answer leaves its shots without a note, and says so. */
export declare const seeShots: (rt: Runtime, o: SeeOptions) => Promise<SeeResult>;
