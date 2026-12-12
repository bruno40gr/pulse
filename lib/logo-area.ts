/**
 * The rectangle the official logo occupies, in the artwork's own pixels. The provider is told
 * to keep this area empty and to start the copy below it, and the compositor places the logo
 * inside exactly these bounds, so a logo can never land on a headline.
 */
export type LogoArea = { x: number; y: number; width: number; height: number }

export function logoArea(format: { width: number; height: number }): LogoArea {
  const margin = Math.round(format.width * 0.045)
  const width = Math.round(format.width * 0.22)
  // Height covers the widest logo the resizer will draw (roughly 1:4), plus a little air.
  const height = Math.round(Math.min(format.height * 0.12, width * 0.34))
  return { x: margin, y: margin, width, height }
}

/** The same rectangle expressed in the provider's canvas pixels. */
export function logoAreaOnCanvas(area: LogoArea, format: { width: number; height: number }, canvas: { width: number; height: number }): LogoArea {
  const scaleX = canvas.width / format.width
  const scaleY = canvas.height / format.height
  return {
    x: Math.round(area.x * scaleX),
    y: Math.round(area.y * scaleY),
    width: Math.round(area.width * scaleX),
    height: Math.round(area.height * scaleY),
  }
}
