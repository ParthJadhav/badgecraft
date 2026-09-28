import { forwardRef, useEffect, useImperativeHandle, useRef, type CSSProperties, type HTMLAttributes } from 'react'
import { MetallicBadge as Badge } from '../badge'
import { cssSize, optionKeySet, pickOptions } from '../option-keys'
import type { BadgeOptions, MetallicBadgeHandle } from '../types'

export type * from '../types'

export interface MetallicBadgeProps
  extends BadgeOptions,
    Omit<HTMLAttributes<HTMLDivElement>, 'onError' | 'color' | 'children'> {
  /** Width and height of the badge (number = px). Default 160. */
  size?: number | string
  /** Accessible label; the badge is exposed as an image. */
  alt?: string
  className?: string
  style?: CSSProperties
}

export interface MetallicBadgeRef extends MetallicBadgeHandle {
  glint(): void
  /** The underlying framework-agnostic instance. */
  readonly instance: Badge | null
}

/**
 * React binding for metallic-badge.
 *
 * ```tsx
 * <MetallicBadge svg="/award.svg" metal="gold" size={200} />
 * ```
 */
export const MetallicBadge = forwardRef<MetallicBadgeRef, MetallicBadgeProps>(function MetallicBadge(props, ref) {
  const { size, alt, style, className, ...rest } = props
  const options = pickOptions(rest as Record<string, unknown>)
  const dom: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(rest)) if (!optionKeySet.has(key)) dom[key] = value

  const hostRef = useRef<HTMLDivElement>(null)
  const badgeRef = useRef<Badge | null>(null)
  const initialOptions = useRef(options)

  useEffect(() => {
    const badge = new Badge(hostRef.current!, initialOptions.current)
    badgeRef.current = badge
    return () => {
      badge.destroy()
      badgeRef.current = null
    }
  }, [])

  // Runs after every render; the core diffs options, so unchanged props cost nothing.
  useEffect(() => {
    badgeRef.current?.setOptions(options)
  })

  useImperativeHandle(
    ref,
    () => ({
      spin: (turns?: number) => badgeRef.current?.spin(turns),
      glint: () => badgeRef.current?.glint(),
      toDataURL: (type?: string, quality?: number) => badgeRef.current?.toDataURL(type, quality) ?? '',
      toBlob: (type?: string, quality?: number) => badgeRef.current?.toBlob(type, quality) ?? Promise.resolve(null),
      get instance() {
        return badgeRef.current
      },
    }),
    [],
  )

  const dim = cssSize(size)
  return (
    <div
      {...dom}
      ref={hostRef}
      role={props.role ?? 'img'}
      aria-label={alt ?? props['aria-label']}
      className={className}
      style={{ display: 'inline-block', position: 'relative', width: dim, height: dim, ...style }}
    />
  )
})

export default MetallicBadge
