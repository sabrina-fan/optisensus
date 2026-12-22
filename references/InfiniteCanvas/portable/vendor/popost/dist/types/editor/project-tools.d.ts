import type { Project } from '../core/project';
import { type ApiResponse, type Ctx } from './http-types';
export declare const hasComparison: (project: Project) => boolean;
/** Match explicitly mapped pages first, then bind unassigned images in the order they were registered. */
export declare const localReferenceImages: (ctx: Ctx) => Promise<ApiResponse>;
export declare const localReferenceImage: (ctx: Ctx) => Promise<ApiResponse>;
export declare const localProjectAssets: (ctx: Ctx) => Promise<ApiResponse>;
