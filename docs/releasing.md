# Releasing metallic-badge

Source repository: https://github.com/ParthJadhav/metallic-badge (private).
The npm package is public so anyone can install it. Its tarball necessarily
contains the distributed renderer, CLI, types, README, license, and source maps;
the private repository does not make the published JavaScript confidential.

## First publication (account owner)

1. Use Node 24 and the pinned pnpm version (`npm install -g pnpm@11.10.0`).
2. Run `pnpm install --frozen-lockfile`, `npm run verify`, and
   `npm run test:tarball`. The last command installs the tarball in a clean
   temporary project, tests imports, types and an actual Chrome export, and saves
   the tested artifact in `artifacts/release/metallic-badge-0.1.0.tgz`.
3. Run `npm login --registry=https://registry.npmjs.org` and complete the browser
   login and any two-factor prompt personally.
4. Publish the exact tested artifact:
   `npm publish artifacts/release/metallic-badge-0.1.0.tgz --access public`.
   Complete any npm two-factor prompt. If npm denies the name, choose an available
   package name, update imports/tests/docs consistently, and rebuild/retest.
5. Check `npm view metallic-badge version` and run
   `npx metallic-badge@0.1.0 --help` from outside the checkout.

Do not create an npm access token or commit credentials for the workflow.

## Set up subsequent automated releases

After the first publication, open the package's settings on npmjs.com and add a
GitHub Actions trusted publisher with these exact values:

| Field | Value |
| --- | --- |
| Organization or user | `ParthJadhav` |
| Repository | `metallic-badge` |
| Workflow filename | `publish.yml` |
| Environment | Leave blank |
| Allowed actions | Allow direct `npm publish` |

The committed `.github/workflows/publish.yml` uses Node 24, `id-token: write`, and
npm OIDC authentication. No `NPM_TOKEN` is required. Private repositories can use
trusted publishing, but do not receive provenance attestations. See
[npm's trusted publishing documentation](https://docs.npmjs.com/trusted-publishers/).

For each later release:

1. Update `CHANGELOG.md` and run `npm version patch --no-git-tag-version` (or minor/major).
2. Run `pnpm install --lockfile-only`, commit, and push to `main`.
3. Wait for all CI jobs, including macOS/Windows/Linux package checks and browser
   regressions, to pass on that commit.
4. Create and push tag `v<package.json version>`, then publish its GitHub release.
5. The workflow checks the tag, reruns verification and tarball tests, then
   publishes the tested artifact to npm.

The workflow accepts stable `x.y.z` versions only and rejects a tag/version
mismatch. The first GitHub release can be published after the bootstrap npm publish.
The workflow checks the registry and skips publication only if the existing
version has exactly the same SHA-512 integrity as the tested tarball; different
contents require a version bump. A draft GitHub release can hold the initial
tarball before account setup is complete.

## Local development and packaging

- `npm run build`: ESM/CJS browser packages, declarations, bundled worker, and
  self-contained CLI browser renderer, and ready-to-serve web Studio in `dist/studio`.
- `npm run verify`: types, unit tests, build/import/SSR tests, CLI tests, Doctor.
- `npm run test:tarball`: verify the distributable, local Studio, and browser embeds in a clean npm project.
- `npm run test:studio:built`: exercise the production editor in Google Chrome after building.
- `npm pack`: build via `prepack`, then produce a ready-to-install tarball.
- `npm publish`: runs `verify` and builds via `prepack` before publication.

Consumers need neither pnpm nor this repository's build tools. Installing the
published tarball has no lifecycle scripts. `test:tarball` uses `npm pack
--ignore-scripts` after a verified build, preventing recursive lifecycle runs.
The `files` allowlist excludes tests, Studio sources, internal product notes, and
local artifacts. Never add `.npmrc` credentials to the package or repository.

## Hosted web Studio

GitHub Pages is configured to use Actions. The private source stays private;
only `dist/studio` is deployed to https://parthjadhav.github.io/metallic-badge/.
`.github/workflows/pages.yml` deploys each published release, or can be run
manually with `gh workflow run pages.yml --ref v<version>`. Release npm and the
website together so version-pinned CDN snippets resolve to the matching package.

The build uses relative asset URLs and can also be uploaded to any static host
under a subdirectory. No server-side code, account, or API key is required.
`studio.html` is the editor; `index.html` is the gallery with integration demos.
