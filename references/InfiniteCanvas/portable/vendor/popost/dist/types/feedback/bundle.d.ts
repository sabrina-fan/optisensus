import { type ProjectTask } from '../providers/task';
import type { Runtime } from '../runtime';
import { type CleanStats } from './clean';
import { type ProjectMedia } from './media';
import { type ProjectFiles } from './project-files';
import { type AgentInfo, type TranscriptPart } from './transcript';
export declare const FORMAT = "popost-feedback/1";
export declare const MESSAGE_MAX_CHARS = 4000;
/** The most the platform takes, compressed. */
export declare const MAX_BUNDLE_BYTES: number;
export interface FeedbackOptions {
    readonly message: string;
    readonly dir?: string;
    readonly transcript?: string;
    readonly noTranscript?: boolean;
    /** The file --transcript names is sent in place of this session's own transcript, because the user asked for it. */
    readonly otherTranscript?: boolean;
    readonly session?: string;
    /** Send no pictures and no video. */
    readonly noMedia?: boolean;
}
export interface BuiltFeedback {
    readonly message: string;
    readonly agent: AgentInfo;
    readonly transcript: TranscriptPart & {
        readonly omittedImages: number;
    };
    readonly projectDir?: string;
    readonly task?: ProjectTask;
    readonly project?: ProjectFiles;
    /** undefined with --no-media or without a project */
    readonly media?: ProjectMedia;
    readonly stats: CleanStats;
    readonly gzip: Uint8Array;
    readonly sha256: string;
}
/** A path under the home folder as `~/…`. */
export declare const tildify: (rt: Runtime, path: string) => string;
/** Where a media file is, as the user would name it: inside the project relative to it, else with home as `~`. */
export declare const mediaPath: (rt: Runtime, projectDir: string | undefined, file: string) => string;
/** Everything that would be sent, cleaned and compressed. Reads only local files; sends nothing. */
export declare const buildFeedback: (rt: Runtime, options: FeedbackOptions) => Promise<BuiltFeedback>;
