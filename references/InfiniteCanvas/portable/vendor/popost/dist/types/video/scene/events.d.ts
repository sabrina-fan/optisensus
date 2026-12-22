/**
 * What a scene sets to happen outside its shot, as the build resolved it (scene check): a sound cue or an animation
 * that starts after the shot ends is never heard or seen, and a line, a beat or a word the scene waits for that its
 * shot does not have leaves the scene on the time it gave instead (popost-times.js records those). A shot whose length
 * follows speech is as long as its clip speaks, so a scene timed in seconds for the reference's shot can run past it.
 */
import type { SceneFact } from '../page/contract';
import type { Problem } from '../types';
/** The shot as the scene's clock sees it: its length in seconds of the video, the clock's offset and rate. */
export interface SceneShot {
    seconds: number;
    offset: number;
    rate?: number;
}
/** Warnings for one scene: cues and animations after its shot, and what it waited for that its shot does not have. */
export declare const sceneEventProblems: (at: string, src: string, fact: SceneFact, shot: SceneShot) => Problem[];
