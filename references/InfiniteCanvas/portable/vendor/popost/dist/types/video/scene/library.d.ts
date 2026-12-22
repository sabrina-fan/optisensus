/**
 * Script files a scene may load: an animation library, or a helper of the Skill. A scene is a page of the project and
 * may load a script file of the project; this puts such a file there. The engine itself knows no library: it pauses
 * and seeks whatever timeline a scene hands over and calls a scene's render(seconds) (page/scene.ts). A file comes
 * from what is installed with the Skill, never from the network, and keeps its own licence: the copy in a project is
 * the unchanged file.
 */
import type { Runtime } from '../../runtime';
/** Where a library's file comes from: an npm package installed with the Skill, or a file of the Skill itself. */
export type LibrarySource = {
    readonly package: string;
    readonly source: string;
} | {
    readonly skillFile: string;
};
export interface SceneLibrary {
    readonly from: LibrarySource;
    /** Where it goes in a project, and how a scene (a file in scenes/) names it. */
    readonly file: string;
    readonly tag: string;
    /** How a scene uses it. */
    readonly use: string;
    readonly licence: string;
}
export declare const LIBRARIES: Readonly<Record<string, SceneLibrary>>;
export declare class LibraryError extends Error {
    name: string;
}
export interface AddedLibrary {
    name: string;
    version: string;
    file: string;
    bytes: number;
    tag: string;
    use: string;
    licence: string;
}
/** Copies a library's file into the project (dir: absolute). The same bytes as the installed file. */
export declare const addLibrary: (rt: Runtime, dir: string, name: string) => Promise<AddedLibrary>;
/** The library a missing script file of a scene belongs to, by the name of the file. */
export declare const libraryOfFile: (src: string) => string | undefined;
