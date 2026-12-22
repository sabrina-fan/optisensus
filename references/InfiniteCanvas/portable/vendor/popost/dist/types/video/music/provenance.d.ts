import type { Runtime } from '../../runtime';
import type { Problem } from '../types';
import type { MusicBreak } from '../sound/breaks';
import { type ClipMusicBasis } from '../sound/modes';
export declare const MUSIC_PLAN_FILE = "music-plan.json";
/**
 * A recorded exception to "clips carry no music" (video-sound.md, R4): which exception, the clip it is for (a path in
 * the project, or "all" for the whole video), and what it rests on, in the words of the reference reading or of the
 * user. It is shown to the user with the plan and its price (music plan, materials).
 */
export interface ClipMusicException {
    basis: ClipMusicBasis;
    clip: string;
    why: string;
}
/**
 * generated: one track made for the whole video; own: the user's file; reference: the reference's own music, its
 * soundtrack kept as it is (popost video replication sound); none: no music. style: the agreed style of a
 * generated track. asked: the user's words when the plan departs from the reading (R5). clipMusic: the recorded
 * exceptions under which clips carry music. unavailable: why a planned bed could not be generated (no account, the
 * generator off): said with the plan and in the notes of materials. silentEnd: the video ends without music on purpose
 * (the words of the reading or of the user): the check that the music lasts to the end is then not made. breaks: the
 * reference's music breaks the bed follows (sound/breaks.ts; seconds of the reference), recorded from the reading with
 * a bed; breaksOff: the bed plays straight through them (music plan --breaks none).
 */
export interface MusicPlan {
    version: 1;
    music: 'generated' | 'own' | 'reference' | 'none';
    style?: string;
    basis?: string;
    asked?: string;
    clipMusic?: ClipMusicException[];
    unavailable?: string;
    silentEnd?: string;
    breaks?: MusicBreak[];
    breaksOff?: true;
}
export declare const readMusicPlan: (rt: Runtime, project: string) => Promise<MusicPlan | undefined>;
/**
 * The music breaks a fill gives its bed: the ones the project's music plan records; none when it turns them off or has
 * no music; the reading's (reading: the template's facts) when no plan records any.
 */
export declare const breaksToFollow: (rt: Runtime, project: string, reading: readonly MusicBreak[] | undefined) => Promise<MusicBreak[]>;
/** The exceptions a project records for music inside its clips. */
export declare const clipMusicExceptions: (rt: Runtime, project: string) => Promise<ClipMusicException[]>;
export declare const writeMusicPlan: (rt: Runtime, project: string, plan: MusicPlan) => Promise<void>;
export interface UserSound {
    version: 1;
    source: 'user';
    given: string;
    from: string;
    audioSha256: string;
    generated?: true;
}
/** Takes a sound file the user gave into the project, with the record that says so. given: the user's words that gave it. */
export declare const ownSound: (rt: Runtime, o: {
    file: string;
    out: string;
    given: string;
}) => Promise<UserSound>;
/** Where a sound file of a project comes from by its record, or undefined when it has none (or the file changed since). */
export declare const soundSource: (rt: Runtime, file: string, project?: string) => Promise<"user" | "generated" | "reference" | undefined>;
/** The length of generated music as `music make` measured the file it wrote (its receipt's fileSeconds), when the receipt is that file's. */
export declare const recordedMusicSeconds: (rt: Runtime, file: string) => Promise<number | undefined>;
/**
 * The record beside a sound effect's file (<file>.sfx.json), written by the command that brought the effect into the
 * project: where it came from (source, e.g. "catalogue" with the catalogue id) and the file's hash. An audio track of
 * role "sfx" plays only a file with such a record in a project made from a reference (project/check-sound.ts).
 */
export declare const EFFECT_RECEIPT = ".sfx.json";
export interface EffectRecord {
    version: 1;
    source: string;
    id?: string;
    audioSha256: string;
}
export declare const writeEffectRecord: (rt: Runtime, file: string, r: {
    source: string;
    id?: string;
}) => Promise<EffectRecord>;
/** Whether an effect's file has its record, and is the file the record was written for. */
export declare const effectRecorded: (rt: Runtime, file: string) => Promise<boolean>;
export declare const SOUND_FIX: string;
/** A sound a fill or a project names that has no record of where it came from. at: the place to report; file: its path in dir. */
export declare const soundProblems: (rt: Runtime, dir: string, file: string, at: string) => Promise<Problem[]>;
/** Whether the video gets a music track of its own: the plan says generated or own, or a recorded sound is already in assets/. */
export declare const hasMusicTrack: (rt: Runtime, project: string) => Promise<boolean>;
