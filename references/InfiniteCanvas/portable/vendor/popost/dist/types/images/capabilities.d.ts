import type { Project } from '../core/project';
import type { JobProvider } from './jobs';
export interface ModelLimits {
    /** The ratios the model declares (`16:9`); `undefined`: not known, or not restricted. */
    readonly aspects?: readonly string[];
    /** How many reference pictures a request may carry. */
    readonly maxReferenceImages: number;
    /** Why the live model list was not used, when it was wanted. */
    readonly unavailable?: string;
}
/** Limits of the model a job on this channel will use. A host channel generates elsewhere, so only the common limits apply. */
export declare const modelLimits: (project: Project, provider: JobProvider, config?: string) => Promise<ModelLimits>;
