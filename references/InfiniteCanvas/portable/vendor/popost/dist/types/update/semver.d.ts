/** The little of semver the update check needs: `major.minor.patch`, with or without a pre-release tag. */
export interface Version {
    readonly major: number;
    readonly minor: number;
    readonly patch: number;
    /** `4.7.0-rc.1`: a pre-release. It is older than `4.7.0` and is never offered as an update. */
    readonly pre: boolean;
}
/** `null` for anything that is not a plain semver version (a range, a tag name, a URL, text with spaces). */
export declare const parseVersion: (text: unknown) => Version | null;
/** Negative when `a` is older than `b`. Two pre-releases of the same version count as equal: neither is ever offered. */
export declare const compareVersions: (a: Version, b: Version) => number;
/**
 * What the published `latest` is to the running `current`: `none` (not newer, a pre-release, or unreadable),
 * `compatible` (a newer patch or minor version) or `major` (a newer major version, which is only ever announced).
 */
export declare const offer: (current: string, latest: unknown) => "none" | "compatible" | "major";
