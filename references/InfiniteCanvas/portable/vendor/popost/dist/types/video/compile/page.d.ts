/**
 * Resolved -> one self-contained HTML page: the page runtime (page/main.ts, bundled ahead of time into page-bundle.ts by
 * bundles/build-video.mjs), the timeline as JSON, minimal CSS. Image src values stay relative URLs; whoever serves the
 * page serves the project directory next to it.
 */
import type { Resolved } from '../types';
/** opts.scale (0 < scale <= 4, default 1) renders the same picture at width*scale x height*scale pixels. */
export declare const compilePage: (resolved: Resolved, opts?: {
    scale?: number;
    nativeFootage?: boolean;
}) => Promise<string>;
