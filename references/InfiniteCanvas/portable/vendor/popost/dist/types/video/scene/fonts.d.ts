import type { Runtime } from '../../runtime';
/** The stylesheets a scene links from the project's css/ directory, by name: the font roles it draws in. */
export declare const fontRolesOf: (html: string) => string[];
/** The role a stylesheet address names, when it is one of the project's css/ directory: "../css/latin-inter.css". */
export declare const roleOfStylesheet: (href: string) => string | undefined;
/** The command that installs font roles into a video project. */
export declare const fontCommand: (project: string, roles: readonly string[]) => string;
/** The ids of the roles the library has (none when it cannot be read). */
export declare const libraryRoles: (rt: Runtime) => Promise<Set<string>>;
export interface AddedFont {
    readonly role: string;
    readonly family: string;
    /** The stylesheet, from the project's directory. */
    readonly css: string;
    /** How a scene (a file in scenes/) links it. */
    readonly tag: string;
}
/** Installs font roles into a project directory: css/<role>.css and fonts/<role>/ (unknown roles: UnknownRoleError). */
export declare const addFonts: (rt: Runtime, dir: string, roles: readonly string[]) => Promise<AddedFont[]>;
