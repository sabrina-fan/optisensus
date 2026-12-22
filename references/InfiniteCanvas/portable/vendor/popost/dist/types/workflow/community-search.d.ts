/** Explicit, local lookup. A result is a candidate; it never changes a creation's selected template. */
export interface SearchableTemplate {
    readonly id: string;
    readonly platform: string;
    readonly categories: readonly string[];
    readonly copy: {
        readonly zh: {
            readonly name: string;
            readonly summary: string;
            readonly useWhen: string;
        };
        readonly en: {
            readonly name: string;
            readonly summary: string;
            readonly useWhen: string;
        };
    };
    readonly match: {
        readonly goals: readonly string[];
        readonly imageCues: readonly string[];
        readonly exclusions: readonly string[];
    };
    readonly revision: string;
}
export interface TemplateSearchQuery {
    readonly q: string;
    readonly platform?: string;
    readonly category?: string;
    readonly limit?: number;
}
export declare const searchTemplateIndex: <T extends SearchableTemplate>(catalog: readonly T[], query: TemplateSearchQuery) => {
    template: T;
    score: number;
}[];
