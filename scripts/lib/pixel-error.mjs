/** Compare matching RGBA captures from the same browser and GPU. */
export function pixelError(bytes, before) {
  if (before.length !== bytes.length) throw new Error('Pixel buffer lengths differ')
  // Compare premultiplied RGB and alpha. Near-transparent pixels can
  // have unstable straight RGB without any visible colour difference.
  let sum = 0, max = 0, changed = 0
  for (let i = 0; i < bytes.length; i += 4) {
    let pixelMax = Math.abs(bytes[i + 3] - before[i + 3])
    sum += pixelMax
    for (let c = 0; c < 3; c++) {
      const delta = Math.abs(bytes[i + c] * bytes[i + 3] / 255 - before[i + c] * before[i + 3] / 255)
      sum += delta
      pixelMax = Math.max(pixelMax, delta)
    }
    max = Math.max(max, pixelMax)
    if (pixelMax > 2) changed++
  }
  return { meanError: sum / bytes.length, maxError: max, changedPixelRatio: changed / (bytes.length / 4) }
}

// Allow tiny GPU interpolation/rounding differences, not a visual redesign.
export function pixelRegression({ meanError, maxError, changedPixelRatio }) {
  return meanError > 0.1 || changedPixelRatio > 0.001 || maxError > 16
}
