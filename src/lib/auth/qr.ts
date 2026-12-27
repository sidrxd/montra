import { encode } from 'uqr'

/** A QR code as `viewBox|path`, drawn on the server: the secret never goes to a third party's image service. */
export function qrPath(text: string): string {
  const { data, size } = encode(text, { border: 4 })
  let d = ''
  data.forEach((row, y) => row.forEach((on, x) => { if (on) d += `M${x} ${y}h1v1h-1z` }))
  return `0 0 ${size} ${size}|${d}`
}
