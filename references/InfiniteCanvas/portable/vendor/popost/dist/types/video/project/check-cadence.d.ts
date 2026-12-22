/**
 * Footage whose frame rate does not fit the canvas's. A 'nearest' use (the default) shows each project frame the source
 * frame nearest its time, so a 24 fps clip on a 30 fps canvas shows one frame in five twice: on steady motion that
 * stutters six times a second (timeline/footage.ts cadenceOf). Check names such a use when its clip moves there, with
 * resample 'interpolate' as the fix. A clip in which a person speaks is left as it is: interpolation can smear hands
 * and mouths, and its picture must stay as it was made with its sound.
 */
import type { Runtime } from '../../runtime';
import type { FootageInfo, Problem, Project, Resolved } from '../types';
/**
 * Irregular frames a second from which a use is named. Fewer pass unseen on most footage: a 24 fps clip on a 25 fps
 * canvas repeats one frame a second, which a talking head hides; 24 on 30 repeats six, which a steady move shows.
 */
export declare const STUTTER_PER_SECOND = 2;
/** A use whose clip is paced unevenly: where it is, how often frames repeat (or are skipped), and the source frames it shows. */
export interface UnevenUse {
    at: string;
    what: string;
    material: string;
    fps: number;
    speed: number;
    kind: 'repeat' | 'skip';
    perSecond: number;
    /** About one frame in this many is irregular. */
    every: number;
    /** The source frames shown: from .. from+count-1. */
    from: number;
    count: number;
}
/** The 'nearest' uses, not of a person speaking, whose clip is paced unevenly at STUTTER_PER_SECOND or more. Pure. */
export declare const unevenUses: (project: Project, r: Resolved, footage: Readonly<Record<string, FootageInfo>>) => UnevenUse[];
/** The warning of a use that stutters, with the measured motion of its frames. */
export declare const stutterProblem: (u: UnevenUse, canvasFps: number, motion: number) => Problem;
/**
 * The warnings of every use that stutters: the uses paced unevenly, each with the motion of the source frames it
 * shows read from its file (media/motion.ts), named when that motion is at least MOVING_LEVEL. root: the project
 * directory, absolute.
 */
export declare const cadenceProblems: (rt: Runtime, root: string, project: Project, r: Resolved, footage: Readonly<Record<string, FootageInfo>>) => Promise<Problem[]>;
