# Releasing badgecraft

Source repository: https://github.com/ParthJadhav/badgecraft (private).
The npm package is public so anyone can install it. Its tarball necessarily
contains the distributed renderer, CLI, types, README, license, and source maps;
the private repository does not make the published JavaScript confidential.

## Verify a release artifact

Use the package version and pnpm release pinned in `package.json`; do not reuse
an old tarball path from a previous release.

```sh
pnpm install --frozen-lockfile
pnpm verify:all
node -p "require('./package.json').version"
```

`test:tarball` saves the tested artifact as
`artifacts/release/badgecraft-<package.json version>.tgz`. Inspect the checks and
that exact artifact before requesting publication. Building or verifying a
release does not authorize an npm publish, tag or hosted deployment.

## Initial account setup (account owner)

If the package is not yet registered, complete npm login and the first publish
personally. Use `npm login --registry=https://registry.npmjs.org`, then publish
the exact tested artifact with `npm publish <tested-tarball> --access public`.
Complete browser login and any two-factor challenge yourself. Check the published
version and run `npx badgecraft@<published-version> --help` outside the checkout.

Do not create an npm access token or commit credentials for the workflow.

## Set up subsequent automated releases

After the first publication, open the package's settings on npmjs.com and add a
GitHub Actions trusted publisher with these exact values:

| Field | Value |
| --- | --- |
| Organization or user | `ParthJadhav` |
| Repository | `badgecraft` |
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
- `npm run verify`: types, unit tests, build/import/SSR tests, docs checks, CLI tests, Doctor.
- `npm run verify:all`: the above plus sequential browser/Studio/bugbash checks and clean tarball installation.
- `npm run test:tarball`: verify the distributable, local Studio, and browser embeds in a clean npm project.
- `npm run test:studio:built`: exercise the production editor in Google Chrome after building.
- `npm pack`: build via `prepack`, then produce a ready-to-install tarball.
- `npm publish`: runs `verify` and builds via `prepack` before publication.

Consumers need neither pnpm nor this repository's build tools. Installing the
published tarball has no lifecycle scripts. `test:tarball` uses `npm pack
--ignore-scripts` after a verified build, preventing recursive lifecycle runs.
The `files` allowlist includes the consumer guides, checked API examples and agent guide, and excludes tests, Studio sources, internal product notes, and
local artifacts. Never add `.npmrc` credentials to the package or repository.

## Hosted web Studio

GitHub Pages is configured to use Actions. The private source stays private;
only `dist/studio` is deployed to https://parthjadhav.github.io/badgecraft/.
`.github/workflows/pages.yml` deploys each published release, or can be run
manually with `gh workflow run pages.yml --ref v<version>`. Release npm and the
website together so version-pinned CDN snippets resolve to the matching package.

The build uses relative asset URLs and can also be uploaded to any static host
under a subdirectory. No server-side code, account, or API key is required.
`studio.html` is the editor; `index.html` is the gallery with integration demos.
