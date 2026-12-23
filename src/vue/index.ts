import {
  defineComponent,
  getCurrentInstance,
  h,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
  type App,
  type PropType,
} from 'vue'
import { Badgecraft as Badge } from '../badge'
import { cssSize, forwardHandle, pickOptions } from '../bindings'
import { DEFAULT_SIZE } from '../options'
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

/** Vue accepts a function or nested arrays of them as a listener. An empty array calls nothing. */
const hasCallback = (listener: unknown): boolean =>
  Array.isArray(listener) ? listener.some(hasCallback) : typeof listener === 'function'

/**
 * Vue 3 binding for badgecraft.
 *
 * ```vue
 * <Badgecraft svg="/award.svg" metal="gold" :size="200" @ready="..." />
 * ```
 */
export const Badgecraft = defineComponent({
  name: 'Badgecraft',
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
    size: { type: [Number, String], default: DEFAULT_SIZE },
    /** Accessible label. */
    alt: String,
  },
  emits: {
    ready: () => true,
    error: (error: Error) => error instanceof Error,
  },
  setup(props, { emit, expose }) {
    const host = ref<HTMLDivElement>()
    const component = getCurrentInstance()!
    let badge: Badge | null = null

    const options = (): BadgeOptions => ({
      ...pickOptions(props as unknown as Record<string, unknown>),
      onReady: () => emit('ready'),
      onError: (error: Error) => {
        // Vnode props aren't reactive, so look for listeners now rather than when building options.
        const listeners = component.vnode.props
        // A `.once` prop stays set after use. Vue's untyped `emitted` record knows if it has fired,
        // including through a manual `$emit`. Read it before emitting, which updates it.
        const { emitted } = component as { emitted?: Record<string, boolean> | null }
        const handled =
          hasCallback(listeners?.onError) || (hasCallback(listeners?.onErrorOnce) && !emitted?.onError)
        emit('error', error)
        if (!handled) console.error(error)
      },
    })

    onMounted(() => {
      badge = new Badge(host.value!, options())
    })
    watch(options, (next) => badge?.setOptions(next), { deep: true })
    onBeforeUnmount(() => {
      badge?.destroy()
      badge = null
    })

    expose({ ...forwardHandle(() => badge), instance: () => badge })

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

// Compile-time guard: every badge option is a prop (or, for callbacks, an event).
type MissingProp = Exclude<keyof BadgeOptions, keyof InstanceType<typeof Badgecraft>['$props']>
const exhaustive: MissingProp extends never ? true : MissingProp = true
void exhaustive

/** `app.use(BadgecraftPlugin)` registers `<Badgecraft>` globally. */
export const BadgecraftPlugin = {
  install(app: App) {
    app.component('Badgecraft', Badgecraft)
  },
}

export default Badgecraft
