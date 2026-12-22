export interface FoundPicture {
    /** As written in the source: an address, or a path beside a local file. */
    src: string;
    alt: string;
    /** The heading the picture stands under ('' before the first one). */
    heading: string;
    /** img: a picture of the content; icon: the page's own icon; social: the picture a page gives link previews. */
    from: 'img' | 'icon' | 'social';
}
export interface FoundLink {
    url: string;
    text: string;
}
export interface SourceReading {
    title: string;
    /** The readable text: a Markdown file as it is, a page without its tags, scripts and styles. */
    text: string;
    pictures: FoundPicture[];
    links: FoundLink[];
    /** Colours the page declares for itself (theme-color), as written. */
    colours: {
        value: string;
        from: string;
    }[];
    headings: string[];
}
/**
 * markdown: the text between the tags is Markdown, so its pictures, links and headings count too (outside fenced code).
 * A README mixes both: `<img>` tags and `![alt](src)`.
 */
export declare const readSource: (content: string, o: {
    markdown: boolean;
}) => SourceReading;
/** A status badge, a counter or a tracker, by its address; and what the alt text of a badge usually says. */
export declare const isBadge: (url: URL, alt: string) => boolean;
/** A picture that calls itself the logo: in its alt text or its file name. */
export declare const isLogo: (src: string, alt: string) => boolean;
/** The last two labels of a host: enough to say that static.example.com and www.example.com are one site. */
export declare const siteOf: (host: string) => string;
/**
 * Which hosts are most likely the product's own site, among the hosts a source links to: the source's own site when
 * it is a page of its own, a site its pictures come from, or a host that carries one of the names (a repository's
 * owner and name). A guess from the addresses: the caller reads the list.
 */
export declare const ownHosts: (hosts: readonly string[], o: {
    page?: string;
    pictureHosts: readonly string[];
    names: readonly string[];
}) => string[];
/** "#abc", "#AABBCC" or "rgb(1, 2, 3)" as "#rrggbb"; undefined for anything else (a name, a gradient, none). */
export declare const hexOf: (value: string) => string | undefined;
/** The colours an SVG paints with (fill, stroke, gradient stops), most used first; neutral: white, black or a gray. */
export declare const svgColours: (svg: string) => {
    hex: string;
    uses: number;
    neutral: boolean;
}[];
