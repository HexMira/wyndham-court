import { build as bundle } from 'esbuild';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const styleMarker = '<!-- INLINE_CSS -->';
const scriptMarker = '<!-- INLINE_JS -->';

const normalizeNewlines = (value) => value.replace(/\r\n?/g, '\n');

function replaceOnce(source, marker, replacement) {
  const first = source.indexOf(marker);
  if (first === -1) throw new Error(`Missing ${marker} in src/index.html`);
  if (source.indexOf(marker, first + marker.length) !== -1) {
    throw new Error(`Expected exactly one ${marker} in src/index.html`);
  }
  return source.slice(0, first) + replacement + source.slice(first + marker.length);
}

function assertInlineUrls(source, label) {
  if (/@import\b/i.test(source)) throw new Error(`${label} contains an @import rule`);
  for (const match of source.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)) {
    const target = match[2].trim();
    if (target && !target.startsWith('#') && !target.toLowerCase().startsWith('data:')) {
      throw new Error(`${label} contains an external url(): ${target}`);
    }
  }
}

function assertSelfContainedTemplate(template) {
  const forbidden = [
    [/<script\b[^>]*\bsrc\s*=/i, 'an external script'],
    [/<script\b[^>]*\btype\s*=\s*(?:"module"|'module'|module(?:\s|>))/i, 'a module script'],
    [/<link\b[^>]*\bhref\s*=/i, 'a linked resource'],
    [/<(?:img|audio|video|source|track|iframe|embed)\b[^>]*\b(?:src|srcset|poster)\s*=/i, 'an external media resource'],
    [/<object\b[^>]*\bdata\s*=/i, 'an external object'],
    [/<(?:image|use)\b[^>]*\b(?:href|xlink:href)\s*=\s*(?!["']#)/i, 'an external SVG resource']
  ];
  for (const [pattern, description] of forbidden) {
    if (pattern.test(template)) throw new Error(`src/index.html contains ${description}`);
  }
  assertInlineUrls(template, 'src/index.html');
}

async function writeAtomically(output, bytes) {
  const temporary = `${output}.tmp-${process.pid}`;
  await writeFile(temporary, bytes);
  try {
    await rename(temporary, output);
  } catch (error) {
    if (process.platform !== 'win32' || !['EEXIST', 'EPERM'].includes(error?.code)) {
      await rm(temporary, { force: true });
      throw error;
    }
    await rm(output, { force: true });
    await rename(temporary, output);
  }
}

export async function buildProject(root = projectRoot) {
  const sourceDir = resolve(root, 'src');
  const [rawTemplate, rawCss, result] = await Promise.all([
    readFile(resolve(sourceDir, 'index.html'), 'utf8'),
    readFile(resolve(sourceDir, 'styles.css'), 'utf8'),
    bundle({
      absWorkingDir: root,
      entryPoints: ['src/app.js'],
      outfile: 'app.js',
      bundle: true,
      write: false,
      format: 'iife',
      platform: 'browser',
      target: ['es2020'],
      charset: 'utf8',
      legalComments: 'none',
      minify: true,
      sourcemap: false,
      metafile: true,
      logLevel: 'silent'
    })
  ]);

  const template = normalizeNewlines(rawTemplate);
  const css = normalizeNewlines(rawCss).trim();
  assertSelfContainedTemplate(template);
  assertInlineUrls(css, 'src/styles.css');

  const externalImports = Object.values(result.metafile.outputs)
    .flatMap((output) => output.imports)
    .filter((entry) => entry.external);
  if (externalImports.length) {
    throw new Error(`Bundled JavaScript retains external imports: ${externalImports.map(({ path }) => path).join(', ')}`);
  }
  if (result.outputFiles.length !== 1) {
    throw new Error(`Expected one JavaScript bundle, received ${result.outputFiles.length}`);
  }

  const js = normalizeNewlines(result.outputFiles[0].text)
    .trim()
    .replace(/<\/script/gi, '<\\/script');
  const safeCss = css.replace(/<\/style/gi, '<\\/style');
  let html = replaceOnce(template, styleMarker, `<style>\n${safeCss}\n</style>`);
  html = replaceOnce(html, scriptMarker, `<script>\n${js}\n</script>`).trimEnd() + '\n';

  const bytes = Buffer.from(html, 'utf8');
  const outputDir = resolve(root, 'dist');
  const outputs = [
    resolve(outputDir, 'index.html'),
    resolve(outputDir, 'wyndham-court-3d.html'),
    resolve(root, 'wyndham-court-3d.html'),
  ];
  await mkdir(outputDir, { recursive: true });
  await Promise.all(outputs.map((output) => writeAtomically(output, bytes)));
  return { bytes, outputs };
}

const invokedDirectly = process.argv[1]
  && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (invokedDirectly) {
  buildProject()
    .then(() => console.log('Built root and dist standalone HTML files'))
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}
