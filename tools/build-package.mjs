#!/usr/bin/env node
// Build one package into dist/packages/<folder> with TypeScript 7.
//
// The compiler is TypeScript 7 (the `typescript7` alias). The `typescript`
// package is TypeScript 6, kept for tools that still need its JavaScript API
// (ts-jest, typescript-eslint, Nx), so Nx's @nx/js:tsc executor would compile
// with 6. This script replaces it and produces the same layout:
//   dist/packages/<folder>/{package.json, *.md, src/**/*.js, src/**/*.d.ts}
//
// Usage: node tools/build-package.mjs <folder>
// Nx builds the packages it depends on first (dependsOn: ^build), and their
// imports resolve to those built declarations, not to their sources.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCOPE = '@nestjs-shopify/';
const folder = process.argv[2];
const projectDirectory = path.join(root, 'packages', folder ?? '');
if (
  !folder ||
  !fs.existsSync(path.join(projectDirectory, 'tsconfig.lib.json'))
) {
  console.error('Usage: node tools/build-package.mjs <package folder>');
  process.exit(1);
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const outDir = path.join(root, 'dist', 'packages', folder);
const manifest = readJson(path.join(projectDirectory, 'package.json'));

// Point the other packages at their built declarations so this compilation
// neither re-emits nor type-checks their sources.
const paths = {};
for (const name of Object.keys(
  readJson(path.join(root, 'tsconfig.base.json')).compilerOptions.paths,
)) {
  if (name === manifest.name) continue;
  paths[name] = [
    path.join(
      root,
      'dist',
      'packages',
      name.slice(SCOPE.length),
      'src',
      'index.d.ts',
    ),
  ];
}

const temporary = path.join(root, 'tmp', 'build');
fs.mkdirSync(temporary, { recursive: true });
const buildConfig = path.join(temporary, `tsconfig.${folder}.json`);
fs.writeFileSync(
  buildConfig,
  JSON.stringify(
    {
      extends: path.join(projectDirectory, 'tsconfig.lib.json'),
      compilerOptions: {
        rootDir: projectDirectory,
        outDir,
        paths,
        tsBuildInfoFile: null,
      },
    },
    null,
    2,
  ),
);

fs.rmSync(outDir, { recursive: true, force: true });
// By path: the bare `tsc` command name is also provided by TypeScript 6 packages.
const tsc = path.join(root, 'node_modules', 'typescript7', 'bin', 'tsc');
try {
  execFileSync(tsc, ['-p', buildConfig], { cwd: root, stdio: 'inherit' });
} catch {
  process.exitCode = 1;
} finally {
  fs.rmSync(buildConfig, { force: true });
}
if (process.exitCode) process.exit();

// Only src/ belongs in the package (tests/helpers are compiled for type-checking only).
for (const entry of fs.readdirSync(outDir)) {
  if (entry !== 'src')
    fs.rmSync(path.join(outDir, entry), { recursive: true, force: true });
}

manifest.main ??= './src/index.js';
if (!manifest.typings) manifest.types ??= './src/index.d.ts';
fs.writeFileSync(
  path.join(outDir, 'package.json'),
  JSON.stringify(manifest, null, 2) + '\n',
);
for (const file of fs.readdirSync(projectDirectory)) {
  if (file.endsWith('.md'))
    fs.copyFileSync(path.join(projectDirectory, file), path.join(outDir, file));
}
console.log(
  `Built ${manifest.name} into ${path.relative(root, outDir)} with TypeScript 7`,
);
