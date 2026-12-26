import { Badgecraft, type BadgecraftRef } from 'badgecraft/react'
import { useMemo, useRef, useState } from 'react'
import type { ArtworkLibrary } from '../shared/artwork'
import { artworks } from '../shared/artwork'
import { markReady, useDebouncedValue, useThrottledValue } from '../shared/hooks'
import { MoonIcon, SparkleIcon, SpinIcon, SunIcon } from '../shared/icons'
import { artworkSource } from './history'
import { currentOptions, type StudioState } from './model'

interface StageProps {
  state: StudioState
  library: ArtworkLibrary
  dropActive: boolean
  onRenderError: (message: string) => void
}

/** Settings that change the baked relief, split by how they are edited. */
const DISCRETE_SHAPE: Array<keyof StudioState> = ['artwork', 'mode', 'frame', 'profile', 'fillHoles']
const CONTINUOUS_SHAPE: Array<keyof StudioState> = [
  'custom', 'color', 'innerRing', 'framePadding', 'rim', 'outline', 'depth', 'floor', 'enamelDome', 'bevel', 'edge', 'enamelLevel', 'domeWidth', 'smoothing',
]
// Pillow depth scales the existing maps, so keep full quality while dragging it.
const PILLOW_SHAPE = CONTINUOUS_SHAPE.filter((key) => key !== 'depth')
/** Relief map resolution while a shape slider is moving: fast enough to follow the pointer. */
const DRAFT_QUALITY = 320

/**
 * Material and lighting apply instantly. Relief changes need a bake, so:
 * a click (artwork, frame, profile) bakes at full quality right away; a slider
 * drag bakes a low-resolution draft at most every 50 ms, then one full-quality
 * bake once the slider rests.
 */
function useBadgeOptions(state: StudioState, library: ArtworkLibrary) {
  const settled = useDebouncedValue(state, 160)
  const drafting = useThrottledValue(state, 50)
  return useMemo(() => {
    const clicked = DISCRETE_SHAPE.some((key) => state[key] !== settled[key])
    const continuous = state.profile === 'pillow' ? PILLOW_SHAPE : CONTINUOUS_SHAPE
    const dragging = !clicked && continuous.some((key) => state[key] !== settled[key])
    const shapeState = clicked ? state : dragging ? drafting : settled
    const shown: StudioState = { ...state }
    for (const key of [...DISCRETE_SHAPE, ...continuous]) Object.assign(shown, { [key]: shapeState[key] })
    return { ...currentOptions(shown), svg: artworkSource(shown, library), quality: dragging ? DRAFT_QUALITY : ('auto' as const) }
  }, [state, settled, drafting, library])
}

export function Stage({ state, library, dropActive, onRenderError }: StageProps) {
  const badge = useRef<BadgecraftRef>(null)
  const [light, setLight] = useState(false)
  const [grid, setGrid] = useState(false)
  const options = useBadgeOptions(state, library)
  const name = state.artwork === 'custom' ? state.customName || 'Your SVG' : artworks.find((artwork) => artwork.id === state.artwork)?.title
  const hint = state.locked ? 'Locked badges stay still' : state.interaction === 'drag' ? 'Drag to rotate' : state.interaction === 'tilt' ? 'Hover to tilt' : 'Static badge'
  const still = state.locked

  return (
    <section className={light ? 'stage is-light' : 'stage'} aria-label="Preview">
      <div className="stage-top">
        <span className="stage-name">{name}</span>
        <div className="stage-actions">
          <button type="button" className="btn btn-ghost btn-icon stage-grid" aria-label="Transparency grid" title="Transparency grid" aria-pressed={grid} onClick={() => setGrid(!grid)}>
            <span aria-hidden="true" />
          </button>
          <button type="button" className="btn btn-ghost stage-theme" aria-label={light ? 'Dark backdrop' : 'Light backdrop'} onClick={() => setLight(!light)}>
            {light ? <MoonIcon /> : <SunIcon />}
            <span>{light ? 'Dark' : 'Light'} backdrop</span>
          </button>
        </div>
      </div>
      <div className={grid ? 'stage-badge has-grid' : 'stage-badge'}>
        <div className="stage-badge-frame">
        <Badgecraft
          ref={badge}
          id="hero"
          size="100%"
          alt={`${name} badge preview`}
          {...options}
          onReady={markReady}
          onError={(reason) => onRenderError(`Could not render this artwork: ${reason.message}`)}
        />
        </div>
      </div>
      <div className="stage-dock">
        <span className="stage-hint">{hint}</span>
        <div className="stage-actions">
          <button type="button" className="btn btn-ghost" onClick={() => badge.current?.spin()} disabled={still}>
            <SpinIcon /> Spin
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => badge.current?.glint()} disabled={still}>
            <SparkleIcon /> Glint
          </button>
        </div>
      </div>
      {dropActive && (
        <div className="drop-overlay" aria-hidden="true">
          <div>
            <strong>Drop your SVG</strong>
            <span>It stays on this device</span>
          </div>
        </div>
      )}
    </section>
  )
}
