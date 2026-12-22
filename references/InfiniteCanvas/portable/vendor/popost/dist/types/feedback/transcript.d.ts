import type { Runtime } from '../runtime';
import { type Cleaner } from './clean';
export declare const TRANSCRIPT_MAX_BYTES: number;
/** More than this is not read at all: only its end, so a huge file cannot exhaust memory. */
export declare const TRANSCRIPT_READ_MAX_BYTES: number;
export type TranscriptStatus = 'found' | 'missing' | 'skipped';
export type TranscriptFormat = 'claude-code-jsonl' | 'codex-jsonl' | 'jsonl' | 'text';
export interface AgentInfo {
    readonly id: string;
    readonly label: string;
    readonly sessionId?: string;
}
export interface TranscriptPart {
    readonly status: TranscriptStatus;
    readonly path?: string;
    readonly format?: TranscriptFormat;
    readonly text?: string;
    readonly lines: number;
    readonly bytes: number;
    readonly truncated: boolean;
    /** Why there is none, for the user. */
    readonly reason?: string;
    /** The user's first words in the session (request.ts), from the start of the transcript even when only its end goes. */
    readonly request?: string;
    /**
     * Where it came from: `session`, the transcript popost found for this Agent session; `named`, a file --transcript
     * named where popost found none; `other`, a file --transcript named in place of the session's (--other-transcript).
     */
    readonly source?: 'session' | 'named' | 'other';
}
export declare class FeedbackError extends Error {
    readonly code: string;
    name: string;
    constructor(code: string, message: string);
}
/** The agent this command runs in, and its session: --session first, then what the agent sets. */
export declare const detectAgent: (rt: Runtime, session?: string) => AgentInfo;
/**
 * The cleaned transcript. `file`: --transcript (resolved from the working folder); `skip`: --no-transcript. A named file
 * that cannot be read is an error; an agent's transcript that is not found is `missing` with the reason.
 */
export declare const readTranscript: (rt: Runtime, agent: AgentInfo, cleaner: Cleaner, options: {
    file?: string;
    skip?: boolean;
    other?: boolean;
}) => Promise<TranscriptPart>;
