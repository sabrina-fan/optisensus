import type { Runtime } from '../../../runtime';
import type { RenderInfo } from '../protocol';
import { type VideoExportSettings } from '../export-settings';
export declare const RENDER_FILE = "out.mp4";
export type { RenderInfo };
export interface RenderJob {
    start(settings?: VideoExportSettings, snapshot?: string): boolean;
    info(): RenderInfo;
    idle(): Promise<void>;
}
export declare const createRenderJob: (rt: Runtime, dir: string, send: (info: RenderInfo) => void) => RenderJob;
