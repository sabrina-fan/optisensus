/**
 * The review of a final video, bound by the CLI (`replication review`): replication.review.json gets the video's
 * SHA-256 and clock, the source's fingerprint and revision, and for the sound, the look and every required event the
 * frames of this very file to inspect: an event's lead-in, middle and resolved frame of its target span in the plan.
 * A verdict stays the agent's: a finding bound to a new video, or to a changed source reading, is pending again.
 */
import type { ReplicationAudioUse, ReplicationContract, ReplicationReview } from './contract';
import type { ReplicationPlan } from './production';
import type { Resolved, ResolvedSegment } from '../types';
/** The final video as the review binds it: its path in the project, SHA-256 and clock. */
export interface ReviewedVideo {
    file: string;
    fingerprint: string;
    fps: number;
    frames: number;
}
export interface BuiltReview {
    review: ReplicationReview;
    /** The video or the source reading changed since the review before: every finding is pending again. */
    changed: boolean;
    /** The frames each finding binds (audio: none, it binds the whole sound). */
    frames: {
        name: string;
        frames: number[];
    }[];
    /** Required events with no frames: not in the plan and not given. */
    missing: string[];
}
/** Sample both sides of each cut and the middle of any transition between them. */
export declare const joinFrames: (segments: readonly Pick<ResolvedSegment, "start" | "end" | "transition">[], fps: number) => {
    at: number;
    frames: number[];
}[];
/** Equal frame counts plus less than a quarter-frame accumulated clock drift preserve frame identity. */
export declare const matchingReviewClock: (clock: {
    frames: number;
    fps: number;
}, video: Pick<ReviewedVideo, "frames" | "fps">) => boolean;
/** Layer visibility can introduce a cut inside a segment, including a static picture used over a generated clip. */
export declare const timelineJoins: (r: Pick<Resolved, "segments" | "items" | "frames" | "canvas">, extra?: readonly number[]) => {
    at: number;
    frames: number[];
}[];
/** n frames spread over total, one in the middle of each nth. */
export declare const spreadFrames: (total: number, n: number) => number[];
/** The lead-in, middle and resolved frame of a target span [a, b), inside the video; two at least where it has two. */
export declare const spanFrames: (span: readonly [number, number], total: number) => number[];
/**
 * The review of v for contract c: old is the review before (its other evidence, verdicts and audio uses are kept
 * while the video and the source reading are the same); visual and events are the frames to bind (events by id,
 * given or from the plan); audioUses fill in what the old review did not have.
 */
export declare const buildReview: (o: {
    contract: ReplicationContract;
    old?: ReplicationReview;
    plan?: ReplicationPlan;
    video: ReviewedVideo;
    visual: number[];
    joins?: ReturnType<typeof joinFrames>;
    events: Readonly<Record<string, number[]>>;
    audioUses?: ReplicationAudioUse[];
}) => BuiltReview;
/** Verdicts given by name (audio, visual or an event id); a name the review does not have is the caller's mistake. */
export declare const withVerdicts: (r: ReplicationReview, passed: readonly string[], failed: readonly string[]) => {
    review: ReplicationReview;
    unknown: string[];
};
