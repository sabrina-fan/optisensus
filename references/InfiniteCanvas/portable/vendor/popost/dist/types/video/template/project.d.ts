import type { Problem, Project } from '../types';
/** What the comparison needs of a template: the canvas height and the measured captions (a Template, or a project's record of one). */
export interface CaptionSizes {
    canvas: {
        height: number;
    };
    captions?: {
        style: {
            size?: number;
        };
        line: {
            size: number;
        };
    };
}
/** Captions this many times smaller or larger than the template's are worth a warning: more than a quarter off. */
export declare const CAPTION_RATIO: number;
/** Caption tracks whose text is much smaller or larger than the template's measured captions, with both sizes in pixels. */
export declare const captionSizeProblems: (pkg: {
    template: CaptionSizes;
}, project: Project) => Problem[];
