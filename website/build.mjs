import { execFileSync } from 'node:child_process';
import { readFile, mkdir, copyFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repository = 'MattDevBzh/KerAI';
const root = fileURLToPath(new URL('../', import.meta.url));

export function releaseData(release) {
  const tag = release.tag_name;
  if (release.draft !== false || release.prerelease !== false || !/^v\d+\.\d+\.\d+$/.test(tag)) {
    throw new Error('Une version stable publiée est nécessaire');
  }
  const base = 'https://github.com/' + repository + '/releases/';
  const name = 'KerAI-' + tag.slice(1);
  const fields = { version: tag, release: base + 'tag/' + tag };
  for (const [platform, file] of Object.entries({
    windows: name + '-win-x64.exe',
    silicon: name + '-mac-arm64.dmg',
    intel: name + '-mac-x64.dmg',
    sums: 'SHA256SUMS',
  })) {
    const asset = release.assets.find((item) => item.name === file);
    const url = base + 'download/' + tag + '/' + file;
    if (
      asset?.state !== 'uploaded' ||
      !Number.isSafeInteger(asset.size) ||
      asset.size <= 0 ||
      asset.browser_download_url !== url
    ) {
      throw new Error('Fichier absent ou invalide : ' + file);
    }
    fields[platform] = url;
    fields[platform + 'Size'] = Math.ceil(asset.size / 1000000) + ' Mo';
  }
  return fields;
}

export function render(template, release) {
  const fields = releaseData(release);
  const html = template.replace(/{{(\w+)}}/g, (match, key) =>
    Object.hasOwn(fields, key) ? fields[key] : match,
  );
  if (html.includes('{{')) throw new Error('Variable manquante dans le modèle');
  return html;
}

async function latest() {
  const headers = { Accept: 'application/vnd.github+json' };
  if (process.env.GH_TOKEN) headers.Authorization = 'Bearer ' + process.env.GH_TOKEN;
  const response = await fetch('https://api.github.com/repos/' + repository + '/releases/latest', {
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error('GitHub Releases HTTP ' + response.status);
  return response.json();
}

async function build() {
  const release = process.argv[2]
    ? JSON.parse(await readFile(process.argv[2], 'utf8'))
    : await latest();
  const destination = join(root, 'artifacts/site');
  const html = render(await readFile(join(root, 'website/index.html'), 'utf8'), release);
  await mkdir(destination, { recursive: true });
  const files = [
    'style.css',
    'site.js',
    'dm-sans.woff2',
    'dm-sans-LICENSE.txt',
    'kerai.png',
    'atelier.png',
    'equipe.png',
    'agents.png',
  ];
  const sources = {
    ...Object.fromEntries(files.map((name) => [name, 'website/' + name])),
    'icon.png': 'resources/icon.png',
    'merlin.png': 'webview/public/avatars/software-architect/idle.png',
    'pixel.png': 'webview/public/avatars/backend-developer/idle.png',
    'shinobi.png': 'webview/public/avatars/code-reviewer/idle.png',
    'jardin.png': 'docs/screenshots/qg-cinema/jardin.png',
  };
  for (const [name, source] of Object.entries(sources)) {
    await copyFile(join(root, source), join(destination, name));
  }
  execFileSync('cwebp', [
    '-quiet',
    '-q',
    '88',
    join(root, 'webview/public/qg/guilde.png'),
    '-o',
    join(destination, 'guilde.webp'),
  ]);
  await writeFile(join(destination, 'index.html'), html);
  console.log('KerAI Desktop ' + release.tag_name + ' · ' + destination);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await build();
