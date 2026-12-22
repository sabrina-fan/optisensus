import type { Runtime } from '../../runtime';
import type { Problem, Project } from '../types';
export declare const SOURCE_DIR = "source";
export declare const sourcePictureProblems: (rt: Runtime, root: string, project: Project) => Promise<Problem[]>;
