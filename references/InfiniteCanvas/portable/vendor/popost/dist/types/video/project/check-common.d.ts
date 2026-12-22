/** What the checks of segments and tracks share: the context, Problem builders, material references and boxes. Spans: check-span.ts. */
import type { Box, FootageInfo, Material, MotionSpec, Problem, Project, WordsInfo } from '../types';
import type { Timeline } from '../timeline/spans';
import type { PlacedToken, TrackWords } from '../timeline/words';
export interface CheckContext {
    project: Project;
    tl: Timeline;
    materials: ReadonlyMap<string, Material>;
    fps: number;
    /** What the build step read from each video material's file; a material that is not in it was not read (its checks are skipped). */
    footage: Readonly<Record<string, FootageInfo>>;
    /** What the build step read from each words file, by material id; a material that is not in it was not read. */
    wordsRead: Readonly<Record<string, WordsInfo>>;
    /** Every audio track whose material names a words file, with its words on the timeline when they were read. */
    words: TrackWords[];
    /** Every word heard in the video, in time order: those of the audio tracks and those measured in the clips (timeline/spoken.ts). */
    spoken?: readonly PlacedToken[];
}
export declare const error: (at: string, message: string, fix: string, allowed?: string[]) => Problem;
export declare const warning: (at: string, message: string, fix: string, allowed?: string[]) => Problem;
type Kind = Material['kind'];
/** A reference from a base or a track to a material: it must exist, be of a needed kind and have a file. */
export declare const materialRef: (ctx: CheckContext, id: string, at: string, need: Kind | readonly Kind[], user: string) => Problem[];
/** 'none' is instant whatever its frames say. */
export declare const motionLength: (m: MotionSpec | undefined, fps: number) => number;
export declare const checkBox: (box: Box, id: string, at: string) => Problem[];
export {};
