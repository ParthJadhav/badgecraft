/** Minimal column-major 4x4 matrix helpers. */
export type Mat4 = Float32Array

export function perspective(fovY: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovY / 2)
  const nf = 1 / (near - far)
  const m = new Float32Array(16)
  m[0] = f / aspect
  m[5] = f
  m[10] = (far + near) * nf
  m[11] = -1
  m[14] = 2 * far * near * nf
  return m
}

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float32Array(16)
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
    }
  }
  return out
}

export function translation(x: number, y: number, z: number): Mat4 {
  const m = identity()
  m[12] = x
  m[13] = y
  m[14] = z
  return m
}

export function identity(): Mat4 {
  const m = new Float32Array(16)
  m[0] = m[5] = m[10] = m[15] = 1
  return m
}

/** Rotation: yaw around Y applied after pitch around X, then roll around Z. */
export function rotation(pitch: number, yaw: number, roll = 0): Mat4 {
  const cx = Math.cos(pitch)
  const sx = Math.sin(pitch)
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  const rx = identity()
  rx[5] = cx
  rx[6] = sx
  rx[9] = -sx
  rx[10] = cx
  const ry = identity()
  ry[0] = cy
  ry[2] = -sy
  ry[8] = sy
  ry[10] = cy
  let m = multiply(ry, rx)
  if (roll) {
    const cz = Math.cos(roll)
    const sz = Math.sin(roll)
    const rz = identity()
    rz[0] = cz
    rz[1] = sz
    rz[4] = -sz
    rz[5] = cz
    m = multiply(m, rz)
  }
  return m
}

export function normalMatrix(m: Mat4): Float32Array {
  // Pure rotations: the upper 3x3 is its own inverse-transpose.
  return new Float32Array([m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]])
}
