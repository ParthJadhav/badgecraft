function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('metallic-badge: the browser could not render the SVG'))
    img.src = url
  })
}

/**
 * Rasterise SVG markup with the browser's own renderer. With a background the
 * result is opaque, so each channel holds exact anti-aliased coverage.
 */
export async function rasterizeSvg(svg: string, size: number, background?: string): Promise<Uint8ClampedArray> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const img = await loadImage(url)
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('metallic-badge: 2D canvas unavailable')
    if (background) {
      ctx.fillStyle = background
      ctx.fillRect(0, 0, size, size)
    }
    ctx.drawImage(img, 0, 0, size, size)
    return ctx.getImageData(0, 0, size, size).data
  } finally {
    URL.revokeObjectURL(url)
  }
}
