import type { Runtime } from '../../runtime';
import { type MusicBreak } from '../sound/breaks';
import { type FootageTable } from '../timeline/resolve';
import type { Problem, Project, Resolved, SpeechBasis } from '../types';
/** The record beside the voice a spoken fill mixed (retarget/speak.ts): <voice file>.mix.json with the file's hash. */
export declare const VOICE_RECEIPT = ".mix.json";
export declare const writeVoiceReceipt: (rt: Runtime, file: string, lines: number) => Promise<void>;
/** The voice-over's lines against the lines people say in clips: one speech at a time. */
export declare const speechOverlap: (r: Resolved) => Problem[];
/**
 * One music source at any moment (video-sound.md, R2 and R4). The video's music track gives way by itself to a clip
 * that brings music (timeline/mix.ts), so what is refused is what the mix cannot settle: two music tracks at once, a
 * music track whose "gain" keeps it up under such a clip, and two clips with music heard together.
 */
export declare const musicOverlap: (r: Resolved) => Problem[];
/**
 * Music inside a clip rests on a recorded basis (R4): every clip made with music names an exception the project's
 * music plan records for it (or for the whole video). Music that changes by segment (b) lets the bed give way under
 * those clips (the mix does it); recorded for the whole video, like one continuous clip (a), it leaves no room for a
 * bed at all.
 */
export declare const clipMusicRecords: (rt: Runtime, dir: string, r: Resolved) => Promise<Problem[]>;
/** A clip in which a person speaks, as the build read it: its rate, where its speech is (seconds) and on what basis. */
export interface SpeakingClip {
    fps: number;
    spans: readonly [number, number][];
    basis: SpeechBasis;
}
/** The speaking clips of a project by their src: the video materials whose facts have speech (media/footage.ts). */
export declare const speakingClipsOf: (project: Project, footage: FootageTable) => Map<string, SpeakingClip>;
/**
 * Speaking clips join by hard cuts. A transition mixes two pictures and takes time; over a spoken word it shows a
 * mouth that is half another picture. Refused: a transition whose frames lie on a line a person says on camera.
 * clips: the speaking clips by src (speakingClipsOf), to say on what basis the times of the line are known.
 */
export declare const speakingCuts: (r: Resolved, clips?: ReadonlyMap<string, SpeakingClip>) => Problem[];
export interface SpeechUse {
    id: string;
    start: number;
    end: number;
    sourceStart: number;
    sourceEnd: number;
}
/** Every heard play of a speaking clip's sound, by src: the shots that show it, and a bed that carries it under others. */
export declare const speechUses: (r: Resolved, project: Project, footage: FootageTable, clips: ReadonlyMap<string, SpeakingClip>) => Map<string, SpeechUse[]>;
/**
 * Native speech is never cut off or skipped by the edit, in any project that plays a clip with speech (a speech receipt
 * beside it, or a strict observation): checked on what the mix actually plays, a bed under other pictures included.
 * Refused: a play that starts or ends inside a stretch of speech unless the play next to it on the timeline continues
 * the same take seamlessly (within one source frame: a visual split rounds its offset), and two plays of a clip back
 * to back whose source jumps forward over speech (words skipped) or back over it (words heard twice). An error when
 * the times were measured or are the slots the lines were asked for: a model speaks near its slots, so a cut inside
 * one most likely cuts a word, and speech-check measures the real times; a play that ends inside a line also gets the
 * length its segment or window needs (check-speech-cut.ts). When no time is known (a receipt without lines, an
 * unobserved strict draft) the whole clip counts as speech, and nothing tells a trimmed silence from a cut word: one
 * warning names those clips and says what to run; the final render asks for the measurement (sound/speech-gate.ts).
 */
export declare const nativeSpeechSplices: (r: Resolved, project: Project, footage: FootageTable) => Problem[];
/** The stretches of speech inside [a, b] (seconds of the source), and how long they are together. */
export declare const speechWithin: (spans: readonly [number, number][], a: number, b: number) => {
    said: [number, number][];
    seconds: number;
};
/** Every audio track of a project made from a reference names a sound with a record; dir: the project directory. */
export declare const soundRecords: (rt: Runtime, dir: string, project: Project) => Promise<Problem[]>;
/** Seconds of the end of a video that its music may leave without: the fade of a track cut to the video, frame rounding. */
export declare const MUSIC_TAIL_SECONDS = 1;
/** A music track's file and its length in seconds (undefined when it could not be read). */
export interface MusicFile {
    file: string;
    seconds?: number;
}
/**
 * A video with music has it to its end: a warning when the last music (a music track, or a clip that brings its own)
 * is heard more than MUSIC_TAIL_SECONDS before the video ends, because a file ran out (a generated track came back
 * shorter, the video became longer) or a track's span ends early. files: each music track's file, by track id.
 */
export declare const musicEnding: (r: Resolved, files: ReadonlyMap<string, MusicFile>) => Problem[];
/**
 * musicEnding for a project directory: the length of a generated track from its receipt (music make measured the file
 * it wrote), else measured here; nothing when the music plan records a silent end.
 */
export declare const musicEndingProblems: (rt: Runtime, dir: string, project: Project, r: Resolved) => Promise<Problem[]>;
/**
 * The bed follows the reference's music breaks (sound/breaks.ts): a warning when there are breaks to follow and the
 * music tracks have fewer gaps than there are breaks. Only their number is compared, not their times: a fill re-timed
 * to its spoken lines moves the gaps with the shots.
 */
export declare const musicBreakGaps: (r: Resolved, project: Project, breaks: readonly MusicBreak[]) => Problem[];
/** musicBreakGaps for a project directory: the breaks its music plan records, unless it turns them off. */
export declare const musicBreakProblems: (rt: Runtime, dir: string, project: Project, r: Resolved) => Promise<Problem[]>;
/** Independent audio may cover non-AI spans in mixed projects, never replace generated clip sound. */
export declare const nativeAudioRecords: (rt: Runtime, dir: string, project: Project, r: Resolved) => Promise<Problem[]>;
