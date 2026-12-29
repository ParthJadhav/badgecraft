#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { createReadStream } from 'node:fs'
import { readFile, writeFile, mkdir, lstat, stat } from 'node:fs/promises'
import { resolve, parse, extname, dirname } from 'node:path'
import { exportLimits as limits, svgTooLarge } from './shared.mjs'

const help = `badgecraft — turn an SVG into a badge image

Usage:
  badgecraft icon.svg [options]
  badgecraft studio [--port 5199] [--open]
  badgecraft icon.svg -o badge.png --metal gold --frame circle
  badgecraft icons/*.svg --out-dir badges --metal gold --frame circle
  cat icon.svg | badgecraft - -o badge.webp

Options:
  -o, --output <path>         Output file (default: <input>.badge.png); - for stdout
      --out-dir <folder>      Folder for <input>.badge.png files (default: next to each SVG)
  -s, --size <pixels>         Square image size, ${limits.size.min}–${limits.size.max} (default: ${limits.size.default})
  -m, --metal <preset>        Metal preset (default: gold)
      --base <preset>         Backplate material (default: onyx)
      --enamel <preset>       Fill material (default: enamel)
      --frame <shape>         circle, hexagon, octagon, shield, square, diamond, star
      --mode <mode>           auto, cloisonne, embossed
      --environment <name>    studio, soft, sunset, night, neon
      --background <color>    CSS color (default: transparent; JPEG: white)
      --color <color>         SVG currentColor (default: white)
      --format <format>       png, webp, jpeg (default: inferred from output)
      --quality <number>      PNG/WebP/JPEG relief resolution, 64–2048 (default: auto)
      --image-quality <0–1>   WebP/JPEG encoding quality (default: ${limits.imageQuality.default})
      --pitch <degrees>       Pitch, -89–89 (default: -5)
      --yaw <degrees>         Yaw, -180–180 (default: -8)
      --roll <degrees>        Roll, -180–180 (default: 0)
      --exposure <number>     Exposure, 0–16 (default: 1)
      --no-shadow             Disable the drop shadow
      --chrome-path <path>    Google Chrome executable (or BADGECRAFT_CHROME_PATH)
      --no-sandbox            Disable Chrome sandbox in restricted containers only
      --timeout <ms>          Startup/render timeout, ${limits.timeout.min}–${limits.timeout.max} (default: ${limits.timeout.default})
  -f, --force                 Overwrite an existing output file
      --list-presets          List material presets
  -h, --help                  Show this help
  -v, --version               Show version

Studio opens an interactive SVG editor locally. Run badgecraft studio --help.
Image exports require Node.js 22+ and Google Chrome. Input must be a self-contained SVG
(maximum 10 MiB). External resources are blocked. PNG/WebP preserve transparency.
Lighting is rasterized; the output is not an editable vector SVG.
`

function number(value, name, lo, hi, integer = false) {
  const n = value?.trim() ? Number(value) : NaN
  if (!Number.isFinite(n) || n < lo || n > hi || (integer && !Number.isInteger(n))) {
    throw new Error(`--${name} must be ${integer ? 'an integer' : 'a number'} from ${lo} to ${hi}.`)
  }
  return n
}

async function fileIdentity(path, inspect) {
  try {
    const info = await inspect(path, { bigint: true })
    if (info.isFile()) return `${info.dev}:${info.ino}`
  } catch {
    // Conversion reports inaccessible inputs and outputs individually.
  }
}

/** Stop a batch before it writes two badges to one path, or a badge over one of its own inputs. */
async function rejectCollisions(files) {
  // The default macOS and Windows file systems ignore case.
  const key = (path) => ['darwin', 'win32'].includes(process.platform) ? resolve(path).toLowerCase() : resolve(path)
  const sources = new Set(files.map(({ input }) => key(input)))
  const writers = new Map()
  for (const { input, output } of files) {
    const target = key(output)
    if (writers.has(target)) throw new Error(`${writers.get(target)} and ${input} would both write to ${output}.`)
    if (sources.has(target)) throw new Error(`The output for ${input} would overwrite another input: ${output}.`)
    writers.set(target, input)
  }

  // Hard links can give an input and output different paths to the same file.
  const identities = new Set()
  for (const { input } of files) {
    const id = await fileIdentity(input, stat)
    if (id) identities.add(id)
  }
  for (const { input, output } of files) {
    const id = await fileIdentity(output, lstat)
    if (identities.has(id)) throw new Error(`The output for ${input} would overwrite another input: ${output}.`)
  }
}

/** Convert one SVG. The CLI has already validated the options. */
async function convert(input, output, options, force) {
  const chunks = []
  let bytes = 0
  for await (const chunk of input === '-' ? process.stdin : createReadStream(input)) {
    bytes += chunk.length
    if (bytes > limits.svgBytes) throw new Error(svgTooLarge)
    chunks.push(chunk)
  }
  const svg = Buffer.concat(chunks).toString('utf8')
  // Exclusive creation prevents accidental overwrite, including concurrent conversions.
  // Render before opening the output so failures never leave empty files.
  if (output !== '-') {
    try {
      const target = await lstat(output)
      if (!force) throw new Error(`Output already exists: ${output}. Use --force to overwrite.`)
      if (!target.isFile()) throw new Error('The output must be a regular file, not a symlink or directory.')
      if (input !== '-') {
        const source = await stat(input)
        if (source.dev === target.dev && source.ino === target.ino) throw new Error('The output must not refer to the input SVG.')
      }
    } catch (error) { if (error.code !== 'ENOENT') throw error }
  }
  // Loaded only here: it imports Playwright, which help, errors and Studio do not need.
  const { renderBadge } = await import('./render.mjs')
  const image = await renderBadge(svg, options)
  if (output === '-') {
    await new Promise((resolve, reject) => process.stdout.write(image, (error) => error ? reject(error) : resolve()))
  } else {
    await mkdir(dirname(resolve(output)), { recursive: true })
    await writeFile(output, image, { flag: force ? 'w' : 'wx' })
    process.stderr.write(`Created ${output} (${options.size ?? limits.size.default} × ${options.size ?? limits.size.default}, ${options.format.toUpperCase()})\n`)
  }
}

async function main() {
  if (process.argv[2] === 'studio') {
    const { runStudio } = await import('./studio.mjs')
    return runStudio(process.argv.slice(3))
  }
  const strings = ['out-dir', 'base', 'enamel', 'frame', 'mode', 'environment', 'background', 'color', 'format', 'quality', 'image-quality', 'pitch', 'yaw', 'roll', 'exposure', 'chrome-path', 'timeout']
  const { values: args, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      ...Object.fromEntries(strings.map((key) => [key, { type: 'string' }])),
      output: { type: 'string', short: 'o' }, size: { type: 'string', short: 's' }, metal: { type: 'string', short: 'm' },
      force: { type: 'boolean', short: 'f' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
      'no-shadow': { type: 'boolean' }, 'no-sandbox': { type: 'boolean' }, 'list-presets': { type: 'boolean' },
    },
  })
  if (args.help) return process.stdout.write(help)
  if (args.version) return process.stdout.write(`${JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version}\n`)
  if (args['list-presets']) {
    const { materials } = await import('../dist/index.js')
    return process.stdout.write(`${Object.keys(materials).join('\n')}\n`)
  }
  if (!positionals.length) throw new Error('Provide one or more SVG files, or - for stdin. Run badgecraft --help for usage.')
  const outDir = args['out-dir']
  if (args.output !== undefined && positionals.length > 1) throw new Error('--output accepts one SVG file. Use --out-dir <folder> for several.')
  if (args.output !== undefined && outDir !== undefined) throw new Error('Use either --output or --out-dir, not both.')
  if (outDir !== undefined && !outDir.trim()) throw new Error('--out-dir must name a folder.')
  if (positionals.includes('-') && (positionals.length > 1 || outDir !== undefined)) throw new Error('Stdin (-) cannot be combined with other SVG files or --out-dir.')
  const files = positionals.map((input) => {
    const { dir, name } = parse(input)
    return { input, output: args.output ?? (input === '-' ? 'badge.png' : resolve(outDir ?? dir, `${name}.badge.png`)) }
  })
  if (files.length > 1) await rejectCollisions(files)
  // Every file in a batch is a .badge.png, so the first one stands for all in the checks below.
  const { input, output } = files[0]
  if (input !== '-' && output !== '-' && resolve(input) === resolve(output)) throw new Error('The output path must differ from the input SVG.')
  const extension = extname(output).slice(1).toLowerCase()
  const format = args.format ?? (output === '-' || !extension ? 'png' : extension === 'jpg' ? 'jpeg' : extension)
  if (!limits.formats.includes(format)) throw new Error('Use a .png, .webp, or .jpg output path, or --format png|webp|jpeg.')
  if (args.format && extension && output !== '-' && extension !== format && !(extension === 'jpg' && format === 'jpeg')) {
    throw new Error('The output extension must match --format.')
  }
  const options = { format }
  const { materials, framePaths, environments } = await import('../dist/index.js')
  for (const key of ['metal', 'base', 'enamel', 'frame', 'mode', 'environment']) {
    if (args[key] === undefined) continue
    const presets = key === 'frame' ? Object.keys(framePaths) : key === 'mode' ? ['auto', 'cloisonne', 'embossed'] : key === 'environment' ? Object.keys(environments) : Object.keys(materials)
    if (!presets.includes(args[key])) throw new Error(`Unknown ${key} '${args[key]}'. Choose: ${presets.join(', ')}.`)
    options[key] = args[key]
  }
  for (const [flag, key, lo, hi, integer] of [
    ['size', 'size', limits.size.min, limits.size.max, true], ['quality', 'quality', 64, 2048, true],
    ['image-quality', 'imageQuality', limits.imageQuality.min, limits.imageQuality.max, false], ['exposure', 'exposure', 0, 16, false],
    ['timeout', 'timeout', limits.timeout.min, limits.timeout.max, true],
  ]) if (args[flag] !== undefined) options[key] = number(args[flag], flag, lo, hi, integer)
  for (const key of ['pitch', 'yaw', 'roll']) if (args[key] !== undefined) {
    options.pose ??= {}
    options.pose[key] = number(args[key], key, key === 'pitch' ? -89 : -180, key === 'pitch' ? 89 : 180)
  }
  for (const key of ['background', 'color']) if (args[key] !== undefined) options[key] = args[key]
  if (args['chrome-path']) options.executablePath = args['chrome-path']
  if (args['no-shadow']) options.shadow = 0
  if (args['no-sandbox']) options.sandbox = false
  if (output === '-' && process.stdout.isTTY) throw new Error('Refusing to write an image to your terminal. Redirect stdout to a file or pipe.')
  if (input === '-' && process.stdin.isTTY) throw new Error('Pipe SVG markup into stdin, or provide a file path.')
  if (files.length === 1) return convert(input, output, options, args.force)
  const failures = []
  for (const file of files) {
    try {
      await convert(file.input, file.output, options, args.force)
    } catch (error) {
      failures.push(`  ${file.input}: ${error.message}\n`)
    }
  }
  if (failures.length) throw new Error(`${failures.length} of ${files.length} files failed:\n${failures.join('').trimEnd()}`)
}

main().catch((error) => {
  process.stderr.write(`badgecraft: ${error.message}\n`)
  process.exitCode = 1
})
