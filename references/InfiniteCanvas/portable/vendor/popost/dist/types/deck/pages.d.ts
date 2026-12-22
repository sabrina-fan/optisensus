import type { PageEntry, Project } from '../core/project';
import type { DeckPage } from './types';
/** One manifest page with its HTML read from the project. */
export declare const loadDeckPage: (project: Project, entry: PageEntry) => Promise<DeckPage>;
/** Every page of the manifest, in manifest order. */
export declare const loadDeckPages: (project: Project) => Promise<DeckPage[]>;
