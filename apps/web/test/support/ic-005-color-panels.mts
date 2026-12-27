import type { Page } from '@playwright/test'

function panel(id: number, x: number, color: string) {
  return `\tGeometry: ${id}, "Geometry::panel${id}", "Mesh" {
\t\tVertices: *12 {
\t\t\ta: 0,0,0,0.45,0,0,0.45,1,0,0,1,0
\t\t}
\t\tPolygonVertexIndex: *6 {
\t\t\ta: 0,1,-3,0,2,-4
\t\t}
\t}
\tModel: ${id + 1}, "Model::panel${id}", "Mesh" {
\t\tProperties70:  {
\t\t\tP: "Lcl Translation", "Lcl Translation", "", "A",${x},0,0
\t\t}
\t}
\tMaterial: ${id + 2}, "Material::panel${id}", "" {
\t\tShadingModel: "phong"
\t\tProperties70:  {
\t\t\tP: "DiffuseColor", "Color", "", "A",${color}
\t\t}
\t}`
}
export const fbx = Buffer.from(`; FBX 7.4.0 project file
; ----------------------------------------------------------
; Offline color panels
FBXHeaderExtension:  {
\tFBXVersion: 7400
}
Objects:  {
${panel(10, 0, '1,0,0')}
${panel(20, 0.55, '0,1,0')}
}
Connections:  {
\tC: "OO",10,11
\tC: "OO",12,11
\tC: "OO",11,0
\tC: "OO",20,21
\tC: "OO",22,21
\tC: "OO",21,0
}
`)

export async function materialPixels(page: Page, id: string) {
  return page.getByTestId(id).evaluate(async (element) => {
    if (!(element instanceof HTMLImageElement || element instanceof HTMLCanvasElement)) {
      throw new Error('未找到预览或截图')
    }
    if (element instanceof HTMLImageElement) await element.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 360
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(element, 0, 0, 640, 360)
    const pixels = ctx.getImageData(0, 0, 640, 360).data
    let red = 0,
      green = 0
    const primary = (r: number, g: number, b: number) => r > 80 && g < 40 && b < 40
    for (let i = 0; i < pixels.length; i += 4) {
      if (primary(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!)) red++
      if (primary(pixels[i + 1]!, pixels[i]!, pixels[i + 2]!)) green++
    }
    const digest = await crypto.subtle.digest('SHA-256', pixels)
    return { red, green, rgbaDigest: Array.from(new Uint8Array(digest)) }
  })
}
