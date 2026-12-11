# Releasing the SnapPoints packages

This fork of [nestjs-shopify](https://github.com/nestjs-shopify/nestjs-shopify)
publishes its packages to GitHub Packages under the `@snappoints` scope:

| Source package             | Published package                     | Tag folder |
| -------------------------- | ------------------------------------- | ---------- |
| `@nestjs-shopify/core`     | `@snappoints/nestjs-shopify-core`     | `core`     |
| `@nestjs-shopify/express`  | `@snappoints/nestjs-shopify-express`  | `express`  |
| `@nestjs-shopify/common`   | `@snappoints/nestjs-shopify-common`   | `common`   |
| `@nestjs-shopify/auth`     | `@snappoints/nestjs-shopify-auth`     | `auth`     |
| `@nestjs-shopify/webhooks` | `@snappoints/nestjs-shopify-webhooks` | `webhooks` |
| `@nestjs-shopify/graphql`  | `@snappoints/nestjs-shopify-graphql`  | `graphql`  |

`@nestjs-shopify/fastify` is not published.

From core 6 / express 3 / common 3 / auth 7 / webhooks 6 / graphql 7, the
packages require `@shopify/shopify-api` 15 and
`@shopify/shopify-app-session-storage` 7 (earlier versions are no longer
supported). NestJS 9 to 12 remain supported.

## Why the names differ

GitHub Packages only accepts the organization's scope. The source keeps the
upstream names so merges from upstream stay conflict-free; CI renames only the
built `package.json` (see `tools/release/snappoints-release.mjs`).

Consumers install the packages through npm aliases, under the upstream names:

```json
"@nestjs-shopify/core": "npm:@snappoints/nestjs-shopify-core@^6.0.0",
"@nestjs-shopify/auth": "npm:@snappoints/nestjs-shopify-auth@^7.0.0"
```

That way the compiled `require('@nestjs-shopify/core')` calls, the peer
dependencies between the packages and the consumer's imports all stay unchanged.
The consumer's `.npmrc` needs:

```
@snappoints:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NPM_TOKEN}
```

## Building with TypeScript 7

The packages compile with TypeScript 7, installed under the alias `typescript7`
(run it as `node_modules/typescript7/bin/tsc`). The `typescript` package is
TypeScript 6 (`tsc6`), kept only for tools that still need its JavaScript API:
ts-jest, typescript-eslint and Nx. Each package's Nx `build` target runs
`tools/build-package.mjs`, which compiles with TypeScript 7 into
`dist/packages/<folder>`.

Don't rename the alias to `@typescript/native`: typescript-eslint declares an
optional peer of that name requiring TypeScript 7.1+, and npm 10 (Node 22) then
fails `npm ci`.

## Release a package

1. Open **Releases → Draft a new release**.
2. In **Choose a tag**, type `<folder>-v<semver>`, for example `core-v6.0.0`, and
   choose **Create new tag** on the commit to release.
3. Fill in the notes and click **Publish release**.
4. In **Actions**, wait for the `prepare` and `publish` jobs of
   _Publish package release_ to succeed.

CI checks the tag, runs lint, tests and the build for every package, installs all
packed packages into an empty NestJS 12 project, then versions, renames and packs
only the selected package and publishes that archive. The tag sets the published
version; CI does not commit anything back. Keep each package's `package.json`
`version` equal to its next or latest release (bump it in the same PR as the
change), so the ranges between packages are checked against real versions.
`release:inspect` warns when the tag and `package.json` disagree.

Check a tag locally with `npm run release:inspect -- core-v6.0.0` and run the
install check with `npm run release:smoke`.

Drafts, tags on their own and edits to an existing release publish nothing. A
published version cannot be overwritten; release a new one instead.

## Order and ranges between packages

Release dependencies first: core → express → common → auth → webhooks → graphql.
Packages refer to each other through peer dependency ranges such as
`"@nestjs-shopify/core": "^6.0.0"`. If a release takes a package outside a range
another package declares (a new major), `release:inspect` warns: widen the range
in the dependent package's `package.json` and release that package too.

## One-time setup after the first publish

For each package, open its **Package settings**:

- **Manage Actions access**: give consuming repositories (such as `shopify-app`)
  the Read role.
- Check the package's visibility.

## Keeping up with upstream

```bash
git remote add upstream https://github.com/nestjs-shopify/nestjs-shopify.git
git fetch upstream
git merge upstream/main
```

Upstream's Changesets files (`.changeset/`) can be ignored: this fork does not
publish with Changesets.
