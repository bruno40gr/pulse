/**
 * The image provider composes any canvas whose sides are multiples of 16 and returns that
 * exact size. Asking for the output's own ratio means the finished artwork fills the frame,
 * so nothing has to be padded, cropped or stretched to reach the requested dimensions.
 */
const step = 16
const pixelBudget = 1_600_000

const gcd = (a: number, b: number): number => b === 0 ? a : gcd(b, a % b)
const lcm = (a: number, b: number): number => a * b / gcd(a, b)

export function providerCanvas(format: { width: number; height: number }) {
  const divisor = gcd(format.width, format.height)
  const ratioWidth = format.width / divisor
  const ratioHeight = format.height / divisor
  // The smallest step that keeps this exact ratio with both sides divisible by 16.
  const scaleStep = lcm(step / gcd(ratioWidth, step), step / gcd(ratioHeight, step))
  const base = { width: ratioWidth * scaleStep, height: ratioHeight * scaleStep }
  const scale = Math.max(1, Math.floor(Math.sqrt(pixelBudget / (base.width * base.height))))
  return { width: base.width * scale, height: base.height * scale }
}
