import type { Project } from './project';
export declare const RENDER_SIGNATURE = "popost-png-v2:scale1:offline:fonts-ready";
export declare const pageFingerprint: (project: Project, pid: string) => Promise<string>;
