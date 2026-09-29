import { MetallicBadge, type BadgeOptions } from 'metallic-badge'
import { samples } from './samples'
import { currentOptions, defaultState, fields, generateCode, MAX_SVG_BYTES, presetValue, restoreState, STORAGE_KEY, type CodeFormat } from './studio-model'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const panel = $<HTMLFormElement>('panel')
const error = $('artwork-error')
const saveStatus = $('save-status')
const actionStatus = $('action-status')
const code = $('code')
const copy = $<HTMLButtonElement>('copy')
const png = $<HTMLButtonElement>('png')
const format = $<HTMLSelectElement>('code-format')
let state = defaultState()
const requestedSample = new URLSearchParams(location.search).get('sample')
if (requestedSample && samples.some((sample) => sample.id === requestedSample)) {
  state = defaultState(requestedSample)
  history.replaceState(null, '', location.pathname)
} else {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved) { state = restoreState(JSON.parse(saved)); saveStatus.textContent = 'Draft restored' }
  } catch { saveStatus.textContent = 'Draft storage unavailable' }
}

type Control = { input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement; output: HTMLOutputElement; reset?: HTMLButtonElement }
const controls = new Map<string, Control>()
let group: HTMLFieldSetElement
let groupName = ''
for (const field of fields) {
  if (field.kind === 'heading') {
    group = document.createElement('fieldset')
    const legend = document.createElement('legend')
    legend.textContent = field.label
    groupName = field.label
    group.append(legend)
    panel.append(group)
    continue
  }
  const row = document.createElement('div')
  row.className = `row${field.kind === 'text' ? ' text-row' : ''}`
  const label = document.createElement('label')
  label.htmlFor = `field-${field.key}`
  label.textContent = field.label
  const output = document.createElement('output')
  output.htmlFor = label.htmlFor
  let input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
  if (field.kind === 'select') {
    input = document.createElement('select')
    for (const option of field.options) input.append(new Option(field.key === 'sample' ? samples.find((sample) => sample.id === option)?.title ?? 'Your SVG' : option, option))
  } else if (field.kind === 'text') {
    input = document.createElement('textarea')
    input.placeholder = 'Paste <svg>…</svg> here'
    input.spellcheck = false
    input.setAttribute('aria-describedby', 'artwork-error')
  } else {
    input = document.createElement('input')
    input.type = field.kind === 'check' ? 'checkbox' : field.kind
    if (field.kind === 'range') Object.assign(input, { min: field.min, max: field.max, step: field.step })
  }
  input.id = label.htmlFor
  input.name = field.key
  // Material groups reuse labels such as "Preset" and "Roughness".
  if (['Metal', 'Enamel'].includes(groupName)) input.setAttribute('aria-label', `${groupName} ${field.label.toLowerCase()}`)
  const entry: Control = { input, output }
  row.append(label, input)
  if (field.kind === 'range' || field.kind === 'color') row.append(output)
  if ('preset' in field && field.preset) {
    const reset = document.createElement('button')
    reset.type = 'button'
    reset.className = 'field-reset'
    reset.textContent = '↶'
    reset.title = `Restore ${groupName.toLowerCase()} ${field.label.toLowerCase()} to preset`
    reset.setAttribute('aria-label', reset.title)
    reset.addEventListener('click', () => { state[field.key] = null; syncControls(); queueApply() })
    entry.reset = reset
    row.append(reset)
  }
  controls.set(field.key, entry)
  input.addEventListener('input', () => {
    if (field.key === 'sample' && input.value !== 'custom') {
      state = defaultState(input.value)
    } else {
      state[field.key] = field.kind === 'range' ? Number(input.value) : field.kind === 'check' ? (input as HTMLInputElement).checked : input.value
      if (field.key === 'custom') state.sample = 'custom'
      if (['metal', 'enamel', 'base'].includes(field.key)) {
        for (const candidate of fields) if ('preset' in candidate && candidate.preset && candidate.key.startsWith(field.key)) state[candidate.key] = null
      }
    }
    syncControls()
    queueApply(field.kind === 'text' || field.kind === 'range' ? 120 : 0)
  })
  group!.append(row)
}
panel.addEventListener('submit', (event) => event.preventDefault())

function syncControls() {
  for (const field of fields) {
    if (field.kind === 'heading') continue
    const { input, output, reset } = controls.get(field.key)!
    const value = state[field.key] ?? presetValue(state, field.key)
    if (field.kind === 'check') (input as HTMLInputElement).checked = Boolean(value)
    else input.value = String(value)
    if (field.kind === 'range') output.value = String(Math.round(Number(value) * 1000) / 1000)
    if (reset) { reset.disabled = state[field.key] === null; output.title = reset.disabled ? 'From material preset' : 'Custom value' }
    if (field.key === 'innerRing') input.disabled = state.frame === 'none'
  }
  $('preview-hint').textContent = state.locked ? 'Locked award · unlock in Motion settings' : state.interaction === 'drag' ? 'Drag to rotate · drop an SVG to begin' : state.interaction === 'tilt' ? 'Hover to tilt · drop an SVG to begin' : 'Drop an SVG to begin'
}

let hero: MetallicBadge | null = null
let revision = 0
let timer: ReturnType<typeof setTimeout> | undefined
let validOptions: BadgeOptions | null = null
let validSource = ''
let exporting = false
let appliedRevision = -1
const sources = new Map<string, Promise<string>>()

function showError(message: string) {
  error.hidden = false
  error.textContent = message
  controls.get('custom')!.input.setAttribute('aria-invalid', 'true')
  copy.disabled = true
  png.disabled = true
  saveStatus.textContent = 'Draft not saved'
}

function queueApply(delay = 0) {
  importRevision++
  revision++
  clearTimeout(timer)
  copy.disabled = true
  png.disabled = true
  timer = setTimeout(() => { void apply(revision) }, delay)
}

async function apply(token: number) {
  const options = currentOptions(state)
  try {
    let source = String(options.svg).trim()
    if (state.sample !== 'custom') {
      let pending = sources.get(source)
      if (!pending) {
        pending = fetch(source).then((response) => { if (!response.ok) throw new Error('Could not load this sample. Try another sample or import an SVG.'); return response.text() })
        sources.set(source, pending)
        pending.catch(() => sources.delete(source))
      }
      source = await pending
    }
    if (token !== revision) return
    if (!source) throw new Error('Paste SVG markup or import an .svg file to see your badge.')
    if (new Blob([source]).size > MAX_SVG_BYTES) throw new Error('Choose an SVG smaller than 1 MB.')
    const parsed = new DOMParser().parseFromString(source, 'image/svg+xml')
    if (parsed.querySelector('parsererror') || parsed.documentElement.localName !== 'svg') throw new Error('This SVG could not be read. Check that it has a complete <svg>…</svg> element. Your last preview is still here.')
    error.hidden = true
    controls.get('custom')!.input.removeAttribute('aria-invalid')
    const callbacks = { onError: (reason: Error) => { if (token === revision) showError(`Could not render this artwork: ${reason.message}`) } }
    const renderOptions = { ...options, svg: source, ...callbacks }
    if (hero) hero.setOptions(renderOptions)
    else {
      hero = new MetallicBadge($('hero'), renderOptions)
      hero.ready.then(() => { (window as unknown as { __ready: boolean }).__ready = true }).catch(() => {})
    }
    validOptions = options
    validSource = source
    appliedRevision = token
    updateCode()
    copy.disabled = false
    png.disabled = exporting
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); saveStatus.textContent = 'Saved on this device' }
    catch { saveStatus.textContent = 'Draft storage unavailable' }
  } catch (reason) {
    if (token === revision) showError(reason instanceof Error ? reason.message : String(reason))
  }
}

function updateCode() {
  if (validOptions) code.textContent = generateCode(validOptions, validSource, format.value as CodeFormat)
  const hint = document.querySelector('#install-hint')!
  hint.querySelector('code')!.textContent = format.value === 'html' ? 'No install needed' : 'npm install metallic-badge'
  hint.querySelector('span')!.textContent = format.value === 'html' ? 'Paste into your HTML page' : 'Then paste into your project'
}
format.addEventListener('change', updateCode)
$('reset').addEventListener('click', () => {
  state = defaultState()
  // Remove the sample link so a reload restores this new draft.
  history.replaceState(null, '', location.pathname)
  syncControls()
  queueApply()
  actionStatus.textContent = 'Reset to the original gold badge.'
})
$('spin').addEventListener('click', () => hero?.spin())
$('glint').addEventListener('click', () => hero?.glint())
$('background').addEventListener('click', () => {
  const light = $('drop-zone').classList.toggle('is-light')
  $('background').setAttribute('aria-pressed', String(light))
  $('background').textContent = light ? 'Dark background' : 'Light background'
})
copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(code.textContent ?? '')
    actionStatus.textContent = 'Code copied. Includes your SVG and current settings.'
  } catch {
    const selection = window.getSelection()
    const range = document.createRange()
    range.selectNodeContents(code)
    selection?.removeAllRanges(); selection?.addRange(range)
    code.focus()
    actionStatus.textContent = 'Clipboard unavailable. Code selected; press ⌘C or Ctrl+C to copy.'
  }
})

let importRevision = 0
const fileInput = $<HTMLInputElement>('svg-file')
$('upload').addEventListener('click', () => fileInput.click())
async function importFile(file?: File) {
  if (!file) return
  const token = ++importRevision
  revision++
  clearTimeout(timer)
  if (!file.name.toLowerCase().endsWith('.svg')) { showError('Choose an .svg file. Export your artwork as SVG from your design tool first.'); return }
  if (file.size > MAX_SVG_BYTES) { showError('Choose an SVG smaller than 1 MB.'); return }
  try {
    const source = await file.text()
    if (token !== importRevision) return
    state.custom = source
    state.sample = 'custom'
    syncControls()
    queueApply()
  } catch { if (token === importRevision) showError('Could not read this file. Try importing it again.') }
}
fileInput.addEventListener('change', () => { void importFile(fileInput.files?.[0]); fileInput.value = '' })
const dropZone = $('drop-zone')
dropZone.addEventListener('dragover', (event) => { event.preventDefault(); dropZone.classList.add('is-dragging') })
dropZone.addEventListener('dragleave', (event) => { if (!dropZone.contains(event.relatedTarget as Node | null)) dropZone.classList.remove('is-dragging') })
dropZone.addEventListener('drop', (event) => { event.preventDefault(); dropZone.classList.remove('is-dragging'); void importFile(event.dataTransfer?.files[0]) })

png.addEventListener('click', async () => {
  if (!validOptions || exporting) return
  exporting = true
  png.disabled = true
  const size = Number($<HTMLSelectElement>('export-size').value)
  const host = document.createElement('div')
  // An independent render gives an exact size and the configured resting pose,
  // even if the live preview is spinning or a new bake is still pending.
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${size}px;height:${size}px;pointer-events:none`
  host.setAttribute('aria-hidden', 'true')
  document.body.append(host)
  let badge: MetallicBadge | undefined
  actionStatus.textContent = `Rendering ${size} × ${size} PNG…`
  try {
    badge = new MetallicBadge(host, { ...validOptions, svg: validSource, interaction: 'none', idle: 'none' })
    await badge.ready
    // The library's backing canvas follows display DPR. Resample to an exact
    // output size so a 1024px export stays 1024px on Retina displays too.
    const output = document.createElement('canvas')
    output.width = output.height = size
    const context = output.getContext('2d')
    if (!context) throw new Error('A 2D canvas is unavailable.')
    context.drawImage(badge.canvas, 0, 0, size, size)
    const blob = await new Promise<Blob | null>((resolve) => output.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('The browser could not create an image.')
    const url = URL.createObjectURL(blob)
    try {
      const link = document.createElement('a')
      link.href = url
      link.download = `metallic-badge-${size}.png`
      link.click()
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000) }
    actionStatus.textContent = `${size} × ${size} PNG downloaded with a transparent background.`
  } catch (reason) { actionStatus.textContent = `Export failed. ${reason instanceof Error ? reason.message : String(reason)}` }
  finally { badge?.destroy(); host.remove(); exporting = false; png.disabled = !error.hidden || appliedRevision !== revision }
})

// Keep the controls near the preview on small screens; code remains one tap away.
if (matchMedia('(max-width: 880px)').matches) $<HTMLDetailsElement>('code').closest('details')!.open = false
syncControls()
queueApply()
