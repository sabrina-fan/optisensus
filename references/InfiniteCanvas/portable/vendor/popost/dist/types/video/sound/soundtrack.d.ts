/**
 * The finished video's sound against the script, as a listener hears it. Every clip can have said its line and every
 * cut can lie in a pause, and the video still says a phrase twice: when one use of a take ends with the words the next
 * begins with, when a window plays a clip on into lines another shot says, when a file holds more than its line. So
 * the rendered video is transcribed whole and its words are held, in order, against the lines the project plays
 * (sound/soundtrack-script.ts): words said twice in a row where the script says them once, a line not heard or cut
 * off, and words no line has. Each finding names its time in the video, the segments playing then and their clips.
 * Matching is tolerant of a recogniser (sound/script-match.ts). Pure: the command hears the video and reads the files.
 */
import type { Problem } from '../types';
/** A line the finished video should say: where on the timeline (frames), by which use, of which clip. */
export interface ScriptLine {
    text: string;
    start: number;
    end: number;
    /** The use that says it: a segment or a window (its id), or an audio track. */
    use: string;
    file?: string;
    /** Its number in its clip's speech receipt (from 1). */
    line?: number;
    /** What the clip itself was heard saying in this line's place ('' when nothing); absent when not measured, and for a voice-over. */
    clipHeard?: string;
}
/**
 * A sound of the timeline that speaks: frames start .. end-1 of the video. heard: all its clip was heard saying;
 * source: how the use plays the clip (the second it starts at, its speed) and the clip's words in seconds of the clip.
 */
export interface SpeakingUse {
    id: string;
    file?: string;
    start: number;
    end: number;
    heard?: string;
    source?: {
        from: number;
        speed: number;
        words: readonly {
            text: string;
            start: number;
            end: number;
        }[];
    };
}
export interface ProjectScript {
    lines: ScriptLine[];
    uses: SpeakingUse[];
}
/** A word heard in the finished video, in frames of the video. */
export interface HeardWord {
    text: string;
    start: number;
    end: number;
}
export interface Timeline {
    fps: number;
    segments: readonly {
        id: string;
        start: number;
        end: number;
    }[];
}
export type FindingKind = 'repeat' | 'missing' | 'cut' | 'extra';
export interface SoundtrackFinding {
    kind: FindingKind;
    level: 'error' | 'warning';
    /** Where it is heard (or, for a line not heard, where it should be): seconds of the video. */
    seconds: number;
    words: string;
    segments: string[];
    files: string[];
    message: string;
    fix: string;
}
/**
 * The findings of a finished video's heard words against the script of its project. Nothing for a project without a
 * script. heard: the transcriber's words of the whole video, in frames of the video.
 */
export declare const checkSoundtrack: (script: ProjectScript, heard: readonly HeardWord[], tl: Timeline) => SoundtrackFinding[];
/** The findings as the problems a command prints: at the first segment playing then. */
export declare const soundtrackProblems: (findings: readonly SoundtrackFinding[]) => Problem[];
