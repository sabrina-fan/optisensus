/** Drop `@import`, external `url()`, `expression()` and `javascript:` from CSS text. */
export declare const cleanCss: (css: string) => string;
interface SanitizeOptions {
    /** Preview only: `<base>` and `<meta http-equiv>` are dropped (the server sets its own base). */
    readonly preview?: boolean;
    /** Preview only: an inline `<script nonce=N>` with this nonce (and no `src`) is kept. */
    readonly nonce?: string | null;
}
export declare const sanitizeHtml: (html: string, options?: SanitizeOptions) => string;
/** A document for the editor's preview frame, and the `Content-Security-Policy` it must be served with. */
export declare const previewHtml: (content: string, nonce: string | null) => {
    body: string;
    csp: string;
};
export {};
