import type { Runtime } from '../../runtime';
import type { Problem } from '../types';
import type { Product } from './sheet';
export declare const REVIEW_FILE = "production/product-review.json";
export type Verdict = 'pending' | 'passed' | 'failed' | 'unseen';
/** What is compared, frame by frame, between the user's picture and the file. */
export declare const ASPECTS: readonly ["shape and outline", "proportions (height to width, tip or cap to body)", "size against the hand, face or body", "printed text, letter by letter", "colours and where each is", "parts (cap, tip, pump, lid) and how they move", "count", "how it is held and used"];
export interface ReviewEntry {
    /** The bytes that were looked at. */
    sha256: string;
    products: string[];
    sheets: string[];
    /** The seconds of the file the sheets show. */
    seconds: number[];
    status: Verdict;
    by?: 'agent' | 'user';
    /** What was compared and found; for by "user", their words. */
    note?: string;
    at?: string;
}
export interface ReviewRecord {
    version: 1;
    files: Record<string, ReviewEntry>;
}
export declare const readReview: (rt: Runtime, dir: string) => Promise<ReviewRecord>;
/** A file as the record names it: its path in the project, with forward slashes; a file outside it by its full path. */
export declare const keyOf: (rt: Runtime, dir: string, file: string) => string;
/** The opening, the middle and the end of a file of `seconds`: not the very first or last frame, which a fade or a cut may own. */
export declare const defaultSeconds: (seconds: number) => number[];
export declare const FRAMES_A_SHEET = 4;
export interface CheckSheet {
    file: string;
    pictures: string[];
    seconds: number[];
}
/**
 * Writes the check sheets of a file for the products it shows and sets its review to pending for these bytes.
 * seconds: the moments to show (default: opening, middle, end); out: the sheets' folder (default review/product).
 */
export declare const buildCheckSheets: (rt: Runtime, o: {
    dir: string;
    file: string;
    products: readonly Product[];
    seconds?: readonly number[];
    out?: string;
}) => Promise<{
    key: string;
    sheets: CheckSheet[];
    entry: ReviewEntry;
}>;
/** Records the verdict for a file whose sheets were built from these very bytes. */
export declare const recordVerdict: (rt: Runtime, o: {
    dir: string;
    file: string;
    status: Exclude<Verdict, "pending">;
    by: "agent" | "user";
    note: string;
}) => Promise<ReviewEntry>;
export interface ReviewLine {
    file: string;
    products: string[];
    status: Verdict | 'unchecked';
    used: boolean;
    sheets?: string[];
    note?: string;
}
/**
 * How the product check stands: every file materials made with a product (its receipt is beside it), and the final
 * video when one is named, with the verdict for its bytes as they are. used: the project's video.json shows the file
 * (every file counts while there is no video.json yet).
 */
export declare const reviewStatus: (rt: Runtime, dir: string, final?: string) => Promise<ReviewLine[]>;
/** What stands between the project and its delivery: every used file that shows the product, and the final video, passed for its bytes. */
export declare const deliveryProblems: (lines: readonly ReviewLine[]) => Problem[];
