/** `settings`: platform, language and the image channel of a project (shared by the `settings` command and `setup`). */
import type { Project } from '../core/project';
export declare const PLATFORMS: readonly ["tiktok", "xiaohongshu", "instagram", "douyin", "x"];
export declare const CHANNELS: readonly ["official", "host", "custom"];
export interface SettingsChange {
    readonly platform?: string;
    readonly language?: string;
    readonly channel?: string;
    readonly model?: string;
}
type Provider = Project['manifest']['provider'];
/** Whether `applySettings(project, change)` would change anything. */
export declare const settingsDiffer: (project: Project, change: SettingsChange) => boolean;
/** Applies the given settings and saves the manifest; returns the project's image provider. */
export declare const applySettings: (project: Project, change: SettingsChange) => Promise<Provider>;
export {};
