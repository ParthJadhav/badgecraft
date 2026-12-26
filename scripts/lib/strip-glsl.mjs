import { readFile } from 'node:fs/promises'

// JS minifiers keep comments inside shader strings. Preserve newlines for driver errors and source maps.
export function stripGlslComments(source) {
  let found = false
  const result = source.replace(/(\/\* glsl \*\/\s*`)([^`]*)`/g, (_, start, shader) => {
    found = true
    const body = shader.replace(/\$\{[^}]*\}|[ \t]*\/\/.*$/gm, part => part.startsWith('${') ? part : '')
    return start + body + '`'
  })
  if (!found) throw new Error('No /* glsl */ templates found in shaders.ts')
  return result
}

export const glslPlugin = {
  name: 'strip-glsl-comments',
  setup(build) {
    build.onLoad({ filter: /[/\\]src[/\\]render[/\\]shaders\.ts$/ }, async ({ path }) => ({
      contents: stripGlslComments(await readFile(path, 'utf8')),
      loader: 'ts',
    }))
  },
}
