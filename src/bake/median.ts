/** Select the upper median in place, without sorting every ridge sample. */
export function upperMedian(values: number[]): number {
  const middle = values.length >> 1
  let left = 0
  let right = values.length - 1
  while (left < right) {
    const a = values[left], b = values[(left + right) >> 1], c = values[right]
    const pivot = a < b ? (b < c ? b : Math.max(a, c)) : (a < c ? a : Math.max(b, c))
    // Three-way partitioning also handles wide plateaus in straight wires.
    let lower = left
    let cursor = left
    let upper = right
    while (cursor <= upper) {
      const value = values[cursor]
      if (value < pivot) {
        values[cursor++] = values[lower]
        values[lower++] = value
      } else if (value > pivot) {
        values[cursor] = values[upper]
        values[upper--] = value
      } else {
        cursor++
      }
    }
    if (middle < lower) right = lower - 1
    else if (middle > upper) left = upper + 1
    else return pivot
  }
  return values[middle]
}
