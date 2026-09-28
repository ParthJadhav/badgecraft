/** Radiance RGBE (.hdr) decoder → linear float RGBA. */
export function decodeHdr(buffer: ArrayBuffer): { width: number; height: number; data: Float32Array } {
  const bytes = new Uint8Array(buffer)
  let pos = 0
  const readLine = () => {
    let s = ''
    while (pos < bytes.length && bytes[pos] !== 0x0a) s += String.fromCharCode(bytes[pos++])
    if (pos >= bytes.length) throw new Error('metallic-badge: truncated HDR header')
    pos++
    return s.replace(/\r$/, '')
  }
  const magic = readLine()
  if (!magic.startsWith('#?')) throw new Error('metallic-badge: not a Radiance HDR file')
  let line = readLine()
  while (line.length > 0) line = readLine()
  const size = readLine().match(/-Y\s+(\d+)\s+\+X\s+(\d+)/)
  if (!size) throw new Error('metallic-badge: unsupported HDR orientation')
  const height = Number(size[1])
  const width = Number(size[2])
  // Bound allocations before trusting dimensions from an external file.
  if (width < 1 || height < 1 || width * height > 16_777_216) {
    throw new Error('metallic-badge: invalid or oversized HDR dimensions')
  }
  const requireBytes = (count: number) => {
    if (pos + count > bytes.length) throw new Error('metallic-badge: truncated HDR pixels')
  }
  const rgbe = new Uint8Array(width * height * 4)
  const scan = new Uint8Array(width * 4)

  for (let y = 0; y < height; y++) {
    requireBytes(4)
    const rle = width >= 8 && width < 32768 && bytes[pos] === 2 && bytes[pos + 1] === 2 && !(bytes[pos + 2] & 0x80)
    if (!rle) {
      // Flat (uncompressed) scanlines.
      requireBytes(width * 4)
      rgbe.set(bytes.subarray(pos, pos + width * 4), y * width * 4)
      pos += width * 4
      continue
    }
    if ((bytes[pos + 2] << 8 | bytes[pos + 3]) !== width) {
      throw new Error('metallic-badge: HDR scanline width mismatch')
    }
    pos += 4
    for (let c = 0; c < 4; c++) {
      let x = 0
      while (x < width) {
        requireBytes(1)
        let count = bytes[pos++]
        const length = count > 128 ? count - 128 : count
        if (length === 0 || x + length > width) throw new Error('metallic-badge: invalid HDR run length')
        requireBytes(count > 128 ? 1 : length)
        if (count > 128) {
          count -= 128
          const v = bytes[pos++]
          for (let k = 0; k < count; k++) scan[(x++) * 4 + c] = v
        } else {
          for (let k = 0; k < count; k++) scan[(x++) * 4 + c] = bytes[pos++]
        }
      }
    }
    rgbe.set(scan, y * width * 4)
  }

  const data = new Float32Array(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const e = rgbe[i * 4 + 3]
    const f = e ? Math.pow(2, e - 136) : 0
    data[i * 4] = rgbe[i * 4] * f
    data[i * 4 + 1] = rgbe[i * 4 + 1] * f
    data[i * 4 + 2] = rgbe[i * 4 + 2] * f
    data[i * 4 + 3] = 1
  }
  return { width, height, data }
}
