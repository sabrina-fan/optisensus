/**
 * The sound cues of a project's scenes, in the project's time. A scene declares where its sounds belong
 * (page/contract.ts, SceneCue): the Skill's motion helper adds a cue for every effect to window.__popostScene.cues,
 * and a scene can write them as JSON in <script type="application/json" id="popost-cues">. Here every scene of the
 * project is opened (no frame is rendered), its cues are read and moved to the time of its segment, so that whoever
 * places sound effects has one list: at which second of the video, which kind of sound, how loud against the others.
 * Without a browser only the cues written as JSON are read, and the result says so.
 */
import type { Runtime } from '../../runtime';
import type { SceneCue } from '../page/contract';
import type { Problem } from '../types';
export interface ProjectCue {
    /** Seconds and frame of the project. */
    at: number;
    frame: number;
    cue: string;
    gain: number;
    effect?: string;
    /** The segment (its id) and the scene file it comes from, and its time inside the scene. */
    segment: string;
    scene: string;
    local: number;
}
export interface CueRead {
    cues: ProjectCue[];
    scenes: {
        segment: string;
        scene: string;
        seconds: [number, number];
        cues: number;
        dropped: number;
    }[];
    problems: Problem[];
    /** 'page': read from the opened scenes; 'static': only the JSON blocks were read (no browser). */
    from: 'page' | 'static';
}
/** The cues a scene's source writes as JSON (the static half of the contract). */
export declare const writtenCues: (html: string) => SceneCue[];
/** Every scene's cues in project time. projectDir: as the user typed it. */
export declare const readCues: (rt: Runtime, projectDir: string) => Promise<CueRead>;
