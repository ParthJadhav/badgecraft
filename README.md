<p align="center">
  <img src="https://www.parthjadhav.com/products/badgecraft/assets/enamel.png" width="96" height="96" alt="">
</p>

<h1 align="center">Badgecraft</h1>

<p align="center">Turn an SVG into an interactive 3D enamel badge.</p>

<p align="center">
  <a href="https://www.parthjadhav.com/products/badgecraft/studio"><strong>Open Studio</strong></a>
  · <a href="https://www.parthjadhav.com/products/badgecraft#gallery">Explore the gallery</a>
  · <a href="https://www.npmjs.com/package/badgecraft">npm</a>
</p>

[![Five sample badges with different shapes, metals, and enamel finishes](docs/badge-showcase.png)](https://www.parthjadhav.com/products/badgecraft#gallery)

Drop an SVG into Studio, pick a finish, and drag to spin your badge. Export a transparent PNG or copy code to embed it in your site. Artwork stays in your browser.

Use the [hosted Studio](https://www.parthjadhav.com/products/badgecraft/studio), or run the same editor on your own computer, for example with private artwork. No project setup needed:

```sh
npx badgecraft studio --open
```

The editor runs locally, requires Node.js 22+ and Google Chrome, and works offline after installation. See the [local Studio guide](docs/cli.md#interactive-web-studio) for ports and other details.

## Embed a badge

```sh
npm install badgecraft
```

```tsx
import { Badgecraft } from 'badgecraft/react'

export function Award() {
  return <Badgecraft svg="/awards/star.svg" metal="gold" size={200} alt="Star award" />
}
```

Badgecraft also works with [Vue](docs/usage.md#vue-3), [Web Components](docs/usage.md#web-component-any-framework-or-plain-html), [vanilla JavaScript](docs/usage.md#vanilla-js), and [plain HTML](docs/usage.md#plain-html--no-build-tools).

## Export from the terminal

```sh
npx badgecraft icon.svg --output badge.png --metal gold

# One badge per file, saved as badges/<name>.badge.png
npx badgecraft icons/*.svg --out-dir badges --metal gold --frame circle
```

The CLI uses Node.js 22+ and Google Chrome. See the [CLI and Node API guide](docs/cli.md) for WebP, JPEG, and scripted exports.

## Options

Explore [materials, lighting, and relief](docs/usage.md#options), the [API reference](docs/api.md), or the [development guide](docs/development.md).

[MIT License](LICENSE)
