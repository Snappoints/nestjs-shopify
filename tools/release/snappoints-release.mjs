#!/usr/bin/env node
// Publishing of this fork's packages to GitHub Packages under @snappoints.
//
// Source keeps upstream's @nestjs-shopify/* names so upstream merges stay
// clean. Only the built package.json in dist/ is renamed, e.g.
// @nestjs-shopify/core -> @snappoints/nestjs-shopify-core. Consumers install
// them through npm aliases ("@nestjs-shopify/core":
// "npm:@snappoints/nestjs-shopify-core@^6.0.0"), so the compiled
// require('@nestjs-shopify/...') calls and the peer dependencies between the
// packages resolve unchanged.
//
// Commands (run `npx nx run-many -t build` first):
//   inspect <tag>                    check a release tag such as core-v6.0.0
//   pack <tag> [--github-output]     version, rename and pack that package
//   smoke [folder...]                install packed packages as consumers do
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import semver from 'semver';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const UPSTREAM_SCOPE = '@nestjs-shopify/';
const SNAPPOINTS_PREFIX = '@snappoints/nestjs-shopify-';
const REGISTRY = 'https://npm.pkg.github.com';
const REPOSITORY = 'https://github.com/Snappoints/nestjs-shopify';
// Published in dependency order. fastify is not published.
export const PUBLISHED = [
  'core',
  'express',
  'common',
  'auth',
  'webhooks',
  'graphql',
];

// Peer versions the smoke test installs next to the packages, as a consumer would.
const CONSUMER_PEERS = [
  '@nestjs/common@^12',
  '@nestjs/core@^12',
  '@nestjs/platform-express@^12',
  '@shopify/shopify-api@^15',
  '@shopify/shopify-app-session-storage@^7',
  'express@^5',
  'reflect-metadata@^0.2',
  'rxjs@^7',
];

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const sourceManifest = (folder) =>
  readJson(path.join(root, 'packages', folder, 'package.json'));
const distDirectory = (folder) => path.join(root, 'dist', 'packages', folder);
export const snappointsName = (upstreamName) =>
  SNAPPOINTS_PREFIX + upstreamName.slice(UPSTREAM_SCOPE.length);

function internalPeers(manifest) {
  return Object.entries({
    ...manifest.dependencies,
    ...manifest.peerDependencies,
  })
    .filter(([name]) => name.startsWith(UPSTREAM_SCOPE))
    .map(([name, range]) => ({
      folder: name.slice(UPSTREAM_SCOPE.length),
      name,
      range,
    }));
}

// A release tag is `<package folder>-v<semver>`, e.g. core-v6.0.0.
export function inspect(tag) {
  const match = /^(.+?)-v(\d.*)$/.exec(tag ?? '');
  if (!match || !PUBLISHED.includes(match[1])) {
    throw new Error(
      `Use a package tag such as core-v6.0.0 (packages: ${PUBLISHED.join(', ')})`,
    );
  }
  const [, folder, version] = match;
  if (semver.valid(version) !== version) {
    throw new Error('The tag must end in an exact semantic version');
  }
  const manifest = sourceManifest(folder);
  if (manifest.name !== UPSTREAM_SCOPE + folder) {
    throw new Error(
      `packages/${folder} must contain ${UPSTREAM_SCOPE}${folder}`,
    );
  }
  // A package another published package depends on must stay inside its range,
  // or consumers of that package get a peer dependency conflict.
  const warnings = [];
  if (manifest.version !== version) {
    warnings.push(
      `packages/${folder}/package.json has version ${manifest.version}, the tag ${version}. ` +
        'The tag wins; update package.json so the next release starts from the right number.',
    );
  }
  for (const dependent of PUBLISHED.filter((other) => other !== folder)) {
    for (const peer of internalPeers(sourceManifest(dependent))) {
      if (peer.folder === folder && !semver.satisfies(version, peer.range)) {
        warnings.push(
          `${dependent} expects ${peer.name}@${peer.range}; ${version} is outside it. ` +
            `Widen that range and release ${dependent} too.`,
        );
      }
    }
  }
  const name = snappointsName(manifest.name);
  return {
    folder,
    version,
    name,
    filename: `${name.slice(1).replace('/', '-')}-${version}.tgz`,
    warnings,
  };
}

// Turn the built package into the publishable @snappoints package.
function rewriteDistManifest(folder, version) {
  const directory = distDirectory(folder);
  const file = path.join(directory, 'package.json');
  if (!fs.existsSync(file)) {
    throw new Error(
      `${file} is missing: run \`npx nx run-many -t build\` first`,
    );
  }
  const manifest = readJson(file);
  if (!manifest.name.startsWith(UPSTREAM_SCOPE)) {
    throw new Error(
      `${file} was already rewritten: rebuild before packing again`,
    );
  }
  manifest.name = snappointsName(manifest.name);
  manifest.version = version;
  manifest.homepage = REPOSITORY;
  manifest.bugs = { url: `${REPOSITORY}/issues` };
  manifest.repository = {
    type: 'git',
    url: `git+${REPOSITORY}.git`,
    directory: `packages/${folder}`,
  };
  manifest.license = 'MIT';
  manifest.publishConfig = { registry: REGISTRY };
  fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n');
  // MIT requires the original copyright notice in every copy.
  fs.copyFileSync(path.join(root, 'LICENSE'), path.join(directory, 'LICENSE'));
  return manifest;
}

function npmPack(folder, destination) {
  const output = execFileSync(
    'npm',
    [
      'pack',
      distDirectory(folder),
      '--ignore-scripts',
      '--json',
      '--pack-destination',
      destination,
    ],
    { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  );
  return path.join(destination, JSON.parse(output)[0].filename);
}

export function pack(
  tag,
  destination = path.join(root, 'artifacts', 'release'),
) {
  const release = inspect(tag);
  fs.mkdirSync(destination, { recursive: true });
  rewriteDistManifest(release.folder, release.version);
  const tarball = npmPack(release.folder, destination);
  if (path.basename(tarball) !== release.filename) {
    throw new Error(
      `Expected ${release.filename}, npm packed ${path.basename(tarball)}`,
    );
  }
  return { ...release, tarball };
}

// Pack the packages with their source versions and install them into an empty
// project the way a consumer does: under their upstream names, with NestJS 12.
// Packs from a temporary copy of dist/ so the build output stays untouched.
export function smoke(folders = PUBLISHED) {
  const temporary = fs.mkdtempSync(
    path.join(os.tmpdir(), 'nestjs-shopify-smoke-'),
  );
  const originalDist = path.join(root, 'dist', 'packages');
  const backup = path.join(temporary, 'dist-backup');
  fs.cpSync(originalDist, backup, { recursive: true });
  try {
    const dependencies = {};
    for (const folder of PUBLISHED) {
      const version = sourceManifest(folder).version;
      rewriteDistManifest(folder, version);
      dependencies[UPSTREAM_SCOPE + folder] =
        `file:${npmPack(folder, temporary)}`;
    }
    const project = path.join(temporary, 'consumer');
    fs.mkdirSync(project);
    fs.writeFileSync(
      path.join(project, 'package.json'),
      JSON.stringify({ name: 'smoke', private: true, dependencies }, null, 2),
    );
    execFileSync(
      'npm',
      [
        'install',
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        '--strict-peer-deps',
        ...CONSUMER_PEERS,
      ],
      { cwd: project, stdio: 'inherit' },
    );
    for (const folder of folders) {
      const name = UPSTREAM_SCOPE + folder;
      const installed = readJson(
        path.join(project, 'node_modules', name, 'package.json'),
      );
      if (installed.name !== snappointsName(name)) {
        throw new Error(
          `${name} resolved to ${installed.name}, not the @snappoints package`,
        );
      }
      execFileSync(
        process.execPath,
        ['-e', `require('reflect-metadata'); require(${JSON.stringify(name)})`],
        { cwd: project, stdio: 'inherit' },
      );
      console.log(
        `${installed.name}@${installed.version}: installs and loads as ${name}`,
      );
    }
  } finally {
    fs.rmSync(originalDist, { recursive: true, force: true });
    fs.cpSync(backup, originalDist, { recursive: true });
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const [command, ...args] = process.argv.slice(2);
  const githubOutput = args.includes('--github-output');
  const positional = args.filter((arg) => !arg.startsWith('--'));
  try {
    if (command === 'inspect' || command === 'pack') {
      const result =
        command === 'pack' ? pack(positional[0]) : inspect(positional[0]);
      for (const warning of result.warnings)
        console.error(`warning: ${warning}`);
      const { warnings, ...output } = result;
      console.log(
        githubOutput
          ? Object.entries(output)
              .map(([key, value]) => `${key}=${value}`)
              .join('\n')
          : JSON.stringify(output, null, 2),
      );
    } else if (command === 'smoke') {
      smoke(positional.length ? positional : PUBLISHED);
    } else {
      throw new Error(
        'Usage: snappoints-release.mjs inspect|pack <tag> | smoke [folder...]',
      );
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
