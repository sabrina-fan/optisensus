/** What the render route needs of the account's entitlement (`cloud/entitlement.ts`). */
export interface ExportAccess {
    premium: boolean;
    verified: boolean;
    pricingUrl?: string;
}
export interface VideoExportSettings {
    name: string;
    resolution: 'original' | '480' | '720' | '1080' | '1440' | '2160';
    dynamicRange: 'sdr';
    fps: number | null;
    bitrate: number | null;
    audio: boolean;
    from?: number;
    to?: number;
}
export declare const readExportSettings: (raw: unknown, canvas: {
    width: number;
    height: number;
}, access: ExportAccess) => VideoExportSettings;
export declare const exportScale: (settings: VideoExportSettings, canvas: {
    width: number;
    height: number;
}) => number;
