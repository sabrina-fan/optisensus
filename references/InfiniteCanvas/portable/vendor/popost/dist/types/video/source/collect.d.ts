import type { Runtime } from '../../runtime';
import { type FoundPicture } from './read';
export declare const INVENTORY_FILE = "pictures.inventory.json";
export declare const MAX_PICTURES = 40;
/** A failure the caller can fix: the address, the file, the network. */
export declare class SourceError extends Error {
    name: string;
}
export interface SourcePicture {
    /** From the directory of the inventory. */
    file: string;
    /** What the source says of it: its alt text, and the heading it stands under. */
    says: string;
    heading: string;
    format: string;
    width?: number;
    height?: number;
    bytes: number;
    from: string;
    kind: FoundPicture['from'];
    logo?: true;
}
export interface SourceEntry {
    source: string;
    title: string;
    /** The saved text, from the directory of the inventory. */
    text: string;
    pictures: SourcePicture[];
    skipped: {
        badges: number;
        pixels: number;
        overLimit: number;
        failed: {
            from: string;
            why: string;
        }[];
    };
    colours: {
        hex: string;
        from: string;
        neutral?: true;
    }[];
    /** Links to what is most likely the product's own site, and the other hosts the source links to. */
    site: {
        hosts: string[];
        links: {
            url: string;
            text: string;
        }[];
    };
    otherHosts: string[];
}
export interface Inventory {
    sources: SourceEntry[];
}
/**
 * Collects a source into outDir: <slug>.md or .txt (its text), pictures/<slug>/NN-name.ext, and its entry in the
 * inventory (an entry of the same source is replaced, its pictures written again).
 */
export declare const collectSource: (rt: Runtime, o: {
    source: string;
    outDir: string;
    maxPictures?: number;
}) => Promise<SourceEntry>;
