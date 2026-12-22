/**
 * The `popost setup` spec: a JSON document that says what the deterministic setup steps should produce. `parseSpec` checks
 * its shape (unknown keys, types, enum values) and reports every problem it finds instead of stopping at the first; what
 * needs the disk (files that must exist, page ids, font roles) is checked in `check.ts`.
 */
import { type Mode } from '../core/project';
import { REF_ROLES } from '../images/references';
import { type SettingsChange } from '../workflow/settings';
export declare const MAX_PAGES = 50;
export declare const PURPOSES: readonly ["material", "composition"];
export type Purpose = (typeof PURPOSES)[number];
export type RefRole = (typeof REF_ROLES)[number];
/** Every entry of a list remembers where it stood in the spec, so that a problem names the right one. */
interface Positioned {
    readonly index: number;
}
export interface ReferenceEntry extends Positioned {
    readonly file: string;
    readonly role: RefRole;
    readonly page?: string;
}
export interface ImageEntry extends Positioned {
    /** The job id; `composition` for the composition job. */
    readonly id: string;
    readonly promptFile: string;
    readonly aspect?: string;
    readonly purpose: Purpose;
    /** Role names (`identity`, `all`, …) and picture paths, as `image prepare --ref` takes them. */
    readonly ref: readonly string[];
}
export interface Spec {
    readonly brief?: string;
    readonly mode?: Mode;
    readonly width?: number;
    readonly height?: number;
    /** A page count (p1…pN) or the explicit page ids. */
    readonly pages?: number | readonly string[];
    readonly settings?: SettingsChange;
    readonly references: readonly ReferenceEntry[];
    readonly fonts: readonly string[];
    readonly plan?: string;
    readonly images: readonly ImageEntry[];
    readonly quote?: boolean;
}
export interface ParsedSpec {
    readonly spec: Spec;
    /** The document is not a spec at all, so there is nothing more to check. */
    readonly unusable?: boolean;
    /** Every shape problem, as `where: what is wrong`. */
    readonly problems: readonly string[];
}
export declare const parseSpec: (raw: unknown) => ParsedSpec;
export {};
