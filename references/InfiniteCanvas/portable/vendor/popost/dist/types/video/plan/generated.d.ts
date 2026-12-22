/**
 * A shot a model fills with words instead of a file: { "generate": "what the clip shows" }. Before anything is
 * checked or built, such a shot becomes a footage fill on a file that does not exist yet, plus a request to make
 * that file (src/generate). The program decides what a model cannot: how long the clip is (what the shot needs,
 * within what the generator makes) and how fast it plays when the shot is longer than the clip.
 */
import type { MaterialRequest } from '../generate/index';
import type { TemplatePackage } from '../template/types';
import type { Problem } from '../types';
export interface GenerateOptions {
    /** The shortest and the longest clip the generator makes, in whole seconds. */
    minSeconds: number;
    maxSeconds: number;
    /** Where the clips go, without the number and the extension. Default "assets/gen". */
    prefix?: string;
    /** Reference pictures sent with every request (the product), as paths in the project. The prompt calls them @image1, @image2 ... */
    images?: string[];
}
/** The slowest a clip may play to cover its shot. */
export declare const SLOWEST = 0.5;
export interface SplitResult {
    /** The answer with every "generate" shot replaced by a footage fill. */
    fill: unknown;
    requests: MaterialRequest[];
    /** The shots that were replaced. */
    shots: number[];
    problems: Problem[];
}
export declare const splitGenerated: (answer: unknown, pkg: TemplatePackage, o: GenerateOptions) => SplitResult;
