// Metres, radians and row-major transforms inside the simulation.
export const RAD = Math.PI / 180
export const clip = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
export const add = (a, b) => a.map((x, i) => x + b[i])
export const sub = (a, b) => a.map((x, i) => x - b[i])
export const scale = (a, s) => a.map(x => x * s)
export const mix = (a, b, s) => a.map((x, i) => x + (b[i] - x) * s)
export const length = a => Math.hypot(...a)
export const unit = a => scale(a, 1 / (length(a) || 1))
export const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2]
export const cross = (a, b) => [
  a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]
]
export const smooth = t => t*t*(3-2*t)
export const rot = (r, [x,y,z]) => [
  r[0]*x + r[1]*y + r[2]*z, r[3]*x + r[4]*y + r[5]*z, r[6]*x + r[7]*y + r[8]*z
]
export const inv = (r, [x,y,z]) => [
  r[0]*x + r[3]*y + r[6]*z, r[1]*x + r[4]*y + r[7]*z, r[2]*x + r[5]*y + r[8]*z
]
export const pos = (d,i) => d.xpos.subarray(3*i,3*i+3)
export const mat = (d,i) => d.xmat.subarray(9*i,9*i+9)
export const world = (d,i,p) => add(rot(mat(d,i),p),pos(d,i))
export const local = (d,i,p) => inv(mat(d,i),sub(p,pos(d,i)))
export const digits = ['thumb','index','middle','ring','little']

// Damped least-squares solve in task space, followed by J transpose.
export function leastSquares(j, delta) {
  const n = delta.length
  const a = j.map((row, i) => [...j.map((col, k) =>
    row.reduce((s, x, l) => s + x*col[l], i === k ? 5e-5 : 0)), delta[i]])
  for (let k=0; k<n; k++) {
    const pivot = a[k][k]
    for (let l=k;l<=n;l++) a[k][l] /= pivot
    for (let i=0;i<n;i++) if (i!==k) {
      const x = a[i][k]
      for (let l=k;l<=n;l++) a[i][l] -= x*a[k][l]
    }
  }
  return j[0].map((_, k) => j.reduce((s, row, i) => s + row[k]*a[i][n], 0))
}

export async function asset(file) {
  const response = await fetch(new URL('media/' + file, import.meta.url))
  if (!response.ok) throw Error(file + ' HTTP ' + response.status)
  let buf = await response.arrayBuffer()
  // Hosts that set Content-Encoding may already have decompressed it.
  if (new DataView(buf).getUint16(0) === 0x1f8b) {
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))
    buf = await new Response(stream).arrayBuffer()
  }
  return file.endsWith('.json.gz') ? JSON.parse(new TextDecoder().decode(buf)) : new Uint8Array(buf)
}
