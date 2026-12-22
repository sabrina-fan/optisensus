import type { Runtime } from '../runtime';
export interface SkillReference {
    path: string;
    exists: boolean;
}
export interface SkillFound {
    ok: true;
    route: 'found';
    path: string;
    skillId: string;
    name: string;
    version: string | null;
    sha256: string;
    references: SkillReference[];
    resourcesPresent: boolean;
    missingRefs: string[];
    fullTextBytes: number;
}
export interface SkillMissing {
    ok: false;
    route: 'error';
    path: string;
    error: string;
}
export type SkillLocation = SkillFound | SkillMissing;
/** Only `name`, `description` and `version` of the front matter are read. */
export declare const parseFrontmatter: (text: string) => Record<string, string>;
export declare const locateSkill: (rt: Runtime, userPath: string) => Promise<SkillLocation>;
export interface Candidate {
    path: string;
    name: string;
    version: string | null;
    sha256: string;
    score: number;
    matchedTokens: string[];
    verdict_authoritative: false;
    note: string;
}
/** Lexical scoring over name and folder name; the platform hint is echoed back and never scored. */
export declare const recallCandidates: (rt: Runtime, brief: string, roots: readonly string[], platformHint?: string | null) => Promise<{
    ok: boolean;
    platform_hint: string | null;
    count: number;
    candidates: Candidate[];
}>;
export declare const detectConflict: (templateChosen: boolean, referenceSupplied: boolean, strict: boolean) => {
    templateChosen: boolean;
    referenceSupplied: boolean;
    strict: boolean;
    conflict: null;
    requiresReview: boolean;
    authorizationField: string;
    note: string;
};
