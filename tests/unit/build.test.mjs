import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProject } from '../../scripts/build.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const indexPath = resolve(root, 'dist/index.html');
const aliasPath = resolve(root, 'dist/wyndham-court-3d.html');
const rootAliasPath = resolve(root, 'wyndham-court-3d.html');
let firstBuild;
let secondBuild;

before(async () => {
  await buildProject(root);
  firstBuild = {
    index: await readFile(indexPath),
    alias: await readFile(aliasPath),
    rootAlias: await readFile(rootAliasPath)
  };
  await buildProject(root);
  secondBuild = {
    index: await readFile(indexPath),
    alias: await readFile(aliasPath),
    rootAlias: await readFile(rootAliasPath)
  };
});

test('builds deterministically with byte-identical entry files', () => {
  assert.deepEqual(firstBuild.index, firstBuild.alias);
  assert.deepEqual(firstBuild.index, firstBuild.rootAlias);
  assert.deepEqual(secondBuild.index, secondBuild.alias);
  assert.deepEqual(secondBuild.index, secondBuild.rootAlias);
  assert.deepEqual(secondBuild.index, firstBuild.index);
});

test('emits self-contained classic HTML', () => {
  const html = secondBuild.index.toString('utf8');
  assert.match(html, /<style\b[^>]*>[\s\S]*<\/style>/i);
  assert.match(html, /<script\b[^>]*>[\s\S]*<\/script>/i);
  assert.match(html, /http-equiv=["']Content-Security-Policy["'][^>]*connect-src 'none'/i);
  assert.doesNotMatch(html, /<script\b[^>]*\bsrc\s*=/i);
  assert.doesNotMatch(html, /<script\b[^>]*\btype\s*=\s*(?:"module"|'module'|module(?:\s|>))/i);
  assert.doesNotMatch(html, /<base\b/i);
  assert.doesNotMatch(html, /@import\b/i);
  assert.doesNotMatch(html, /<!-- INLINE_(?:CSS|JS) -->/);

  const resourceTags = html.matchAll(/<(script|link|img|source|audio|video|track|iframe|embed|object|image|use)\b[^>]*>/gi);
  for (const tagMatch of resourceTags) {
    const tag = tagMatch[0];
    for (const attribute of tag.matchAll(/\b(src|srcset|href|poster|data|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
      const target = (attribute[2] ?? attribute[3] ?? attribute[4]).trim();
      assert.ok(
        !target || target.startsWith('#') || target.toLowerCase().startsWith('data:'),
        `external runtime reference found: ${target}`
      );
    }
  }

  for (const match of html.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)) {
    const target = match[2].trim();
    assert.ok(
      !target || target.startsWith('#') || target.toLowerCase().startsWith('data:'),
      `external CSS reference found: ${target}`
    );
  }
});
