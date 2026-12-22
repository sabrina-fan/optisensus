import type { Runtime } from '../../runtime';
import type { Transcript } from '../speech/types';
import type { FootageInfo, Problem, Project, Resolved } from '../types';
import { type ProjectScript, type SoundtrackFinding } from './soundtrack';
/** Where the last check of a finished video's sound track is kept, in the project. */
export declare const SOUNDTRACK_FILE = "soundtrack.check.json";
declare const FORMAT = "popost-video-soundtrack-check";
export interface SoundtrackRecord {
    format: typeof FORMAT;
    version: 1;
    /** The SHA-256 of the render that was heard. */
    artifactSha256: string;
    /** Lines of the script the render should say, and what was heard in it. */
    lines: number;
    heard: string;
    findings: SoundtrackFinding[];
    ok: boolean;
}
export interface SoundtrackRun {
    script: ProjectScript & {
        languages: string[];
    };
    findings: SoundtrackFinding[];
    problems: Problem[];
    record: SoundtrackRecord;
}
/** The script of a built project (compile/index.ts, BuiltPage with timelineOnly or whole). */
export declare const scriptOfBuilt: (rt: Runtime, dir: string, built: {
    project: Project;
    resolved: Resolved;
    facts?: Readonly<Record<string, FootageInfo>>;
}) => Promise<ProjectScript & {
    languages: string[];
}>;
/**
 * The findings of a render's transcript against the script, written as the project's record. transcript: undefined for
 * a render without sound (every line is then missing). Its frames are the render's; the timeline's may differ in rate.
 */
export declare const runSoundtrackCheck: (rt: Runtime, o: {
    dir: string;
    video: string;
    resolved: Resolved;
    script: ProjectScript & {
        languages: string[];
    };
    transcript?: Transcript;
}) => Promise<SoundtrackRun>;
/**
 * What a final review asks of a project that has a script: the sound track of this very artifact was checked and has
 * no error. Nothing for a project that says nothing. shown, artifact: as the user typed them, for the command.
 */
export declare const finalSpeechGate: (rt: Runtime, o: {
    dir: string;
    shown: string;
    artifact: string;
    fingerprint: string;
    lines: number;
}) => Promise<Problem[]>;
export {};
