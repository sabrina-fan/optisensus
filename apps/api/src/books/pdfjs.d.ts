declare module 'pdfjs-dist/legacy/build/pdf.mjs' {
  export type PdfJsViewport = { width: number; height: number }
  export type PdfJsTextContent = { items: unknown[] }
  export type PdfJsPage = {
    rotate: number
    view: number[]
    getViewport(params: { scale: number }): PdfJsViewport
    getTextContent(): Promise<PdfJsTextContent>
    render(params: { canvasContext: unknown; viewport: PdfJsViewport; canvas: unknown }): {
      promise: Promise<void>
    }
  }
  export type PdfJsDocument = {
    numPages: number
    getPage(pageNumber: number): Promise<PdfJsPage>
    getMetadata(): Promise<{ info?: Record<string, unknown> }>
  }
  export type PdfJsLoadingTask = {
    promise: Promise<PdfJsDocument>
    destroy(): Promise<void>
  }
  export function getDocument(params: Record<string, unknown>): PdfJsLoadingTask
}
