import type { Runtime } from '../../runtime';
import { type Verdict } from '../product/review';
import type { Problem } from '../types';
export declare const SITTING_REVIEW_FILE = "production/sitting-review.json";
export interface SittingReviewEntry {
    /** What the sheets show and the verdict is about: the "shares" text, the picture's bytes and each file's bytes. */
    fingerprint: string;
    shares: string;
    picture: string;
    files: string[];
    sheets: string[];
    status: Verdict;
    by?: 'agent' | 'user';
    note?: string;
    at?: string;
}
export interface SittingReviewRecord {
    version: 1;
    sittings: Record<string, SittingReviewEntry>;
}
export declare const readSittingReview: (rt: Runtime, dir: string) => Promise<SittingReviewRecord>;
/** Rows of one sheet: more files make more sheets, each small enough to open at full size. */
export declare const ROWS_A_SHEET = 4;
export interface BuiltSheet {
    id: string;
    picture: string;
    files: string[];
    sheets: string[];
    shares: string;
    missing: string[];
}
/** Draws the sheets of a sitting from its files as they are, and sets its review pending for them. out: the sheets' folder (default review/sitting). */
export declare const buildSittingSheets: (rt: Runtime, o: {
    dir: string;
    id: string;
    out?: string;
}) => Promise<BuiltSheet>;
/** Records the verdict for a sitting whose sheets were drawn from its files, picture and "shares" as they are. */
export declare const recordSittingVerdict: (rt: Runtime, o: {
    dir: string;
    id: string;
    status: Exclude<Verdict, "pending">;
    by: "agent" | "user";
    note: string;
}) => Promise<SittingReviewEntry>;
export interface SittingLine {
    id: string;
    shares: string;
    files: string[];
    missing: string[];
    status: Verdict | 'unchecked';
    used: boolean;
    sheets?: string[];
    note?: string;
}
/**
 * How the review of every sitting of the project stands, for its files as they are. A sitting is reviewed once one of
 * its files is made; used: the project's video.json shows one of them (every sitting counts while there is none).
 */
export declare const sittingStatus: (rt: Runtime, dir: string) => Promise<SittingLine[]>;
/**
 * What stands between the project and its render for delivery: every used sitting has a verdict for its files as they
 * are. A failed or unseen verdict is a warning: what it says goes into the delivery notes unless the clip is made again.
 */
export declare const sittingProblemsBeforeDelivery: (lines: readonly SittingLine[], project?: string) => Problem[];
