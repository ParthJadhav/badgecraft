import {
  defineComponent,
  h,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
  type App,
  type PropType,
} from 'vue'
import { MetallicBadge as Badge } from '../badge'
import { cssSize, pickOptions } from '../option-keys'
import type {
  BadgeMode,
  BadgeOptions,
  EnvironmentInput,
  FrameOptions,
  FrameShape,
  IdleAnimation,
  Interaction,
  MaterialInput,
  ReliefOptions,
  ToneMapping,
} from '../types'

export type * from '../types'

const material = [String, Object] as PropType<MaterialInput>
// Booleans default to undefined so the library's own defaults apply.
const bool = { type: Boolean, default: undefined }

/**
 * Vue 3 binding for metallic-badge.
 *
 * ```vue
 * <MetallicBadge svg="/award.svg" metal="gold" :size="200" @ready="..." />
 * ```
 */
export const MetallicBadge = defineComponent({
  name: 'MetallicBadge',
  props: {
    svg: { type: [String, Object] as PropType<string | SVGElement>, required: true },
    mode: String as PropType<BadgeMode>,
    metal: material,
    enamel: material,
    base: material,
    accent: material,
    color: String,
    frame: [String, Object] as PropType<FrameShape | FrameOptions | null>,
    rim: Number,
    outline: [Number, String] as PropType<number | 'auto'>,
    fillHoles: bool,
    relief: Object as PropType<ReliefOptions>,
    environment: [String, Object] as PropType<EnvironmentInput>,
    environmentRotation: Number,
    exposure: Number,
    toneMapping: String as PropType<ToneMapping>,
    interaction: String as PropType<Interaction>,
    tiltMax: Number,
    pose: Object as PropType<BadgeOptions['pose']>,
    idle: String as PropType<IdleAnimation>,
    locked: bool,
    lockedColor: String,
    shadow: Number,
    quality: [Number, String] as PropType<number | 'auto'>,
    padding: Number,
    /** Width and height (number = px). Default 160. */
    size: { type: [Number, String], default: 160 },
    /** Accessible label. */
    alt: String,
  },
  emits: {
    ready: () => true,
    error: (error: Error) => error instanceof Error,
  },
  setup(props, { emit, expose }) {
    const host = ref<HTMLDivElement>()
    let badge: Badge | null = null

    const options = (): BadgeOptions => ({
      ...pickOptions(props as unknown as Record<string, unknown>),
      onReady: () => emit('ready'),
      onError: (error: Error) => emit('error', error),
    })

    onMounted(() => {
      badge = new Badge(host.value!, options())
    })
    watch(options, (next) => badge?.setOptions(next), { deep: true })
    onBeforeUnmount(() => {
      badge?.destroy()
      badge = null
    })

    expose({
      spin: (turns?: number) => badge?.spin(turns),
      glint: () => badge?.glint(),
      toDataURL: (type?: string, quality?: number) => badge?.toDataURL(type, quality) ?? '',
      toBlob: (type?: string, quality?: number) => badge?.toBlob(type, quality) ?? Promise.resolve(null),
      instance: () => badge,
    })

    return () => {
      const dim = cssSize(props.size)
      return h('div', {
        ref: host,
        role: 'img',
        'aria-label': props.alt,
        style: { display: 'inline-block', position: 'relative', width: dim, height: dim },
      })
    }
  },
})

/** `app.use(MetallicBadgePlugin)` registers `<MetallicBadge>` globally. */
export const MetallicBadgePlugin = {
  install(app: App) {
    app.component('MetallicBadge', MetallicBadge)
  },
}

export default MetallicBadge
