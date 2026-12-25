import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { render, releaseData } from './build.mjs';

const repo = 'https://github.com/MattDevBzh/KerAI/releases/';
const template = await readFile(new URL('./index.html', import.meta.url), 'utf8');
function fixture() {
  const assets = [
    'KerAI-3.1.2-win-x64.exe',
    'KerAI-3.1.2-mac-arm64.dmg',
    'KerAI-3.1.2-mac-x64.dmg',
    'SHA256SUMS',
  ].map((name) => ({
    name,
    state: 'uploaded',
    size: 152300000,
    browser_download_url: repo + 'download/v3.1.2/' + name,
  }));
  return { tag_name: 'v3.1.2', draft: false, prerelease: false, assets };
}
test('Trois installateurs et les empreintes de la même version stable', () => {
  const release = fixture();
  const html = render(template, release);
  for (const item of release.assets)
    assert.ok(html.includes('href="' + item.browser_download_url + '"'));
  assert.ok(html.includes(repo + 'tag/v3.1.2'));
  assert.ok(html.includes('153 Mo'));
  assert.ok(!html.includes('{{'));
});
test('Copilot est exclusif, dès la présentation et avant les téléchargements', () => {
  const html = render(template, fixture())
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ');
  const phrase = 'Compatible exclusivement avec GitHub Copilot';
  assert.ok(html.indexOf(phrase) >= 0 && html.indexOf(phrase) < html.indexOf('Tes agents codent'));
  assert.ok(html.lastIndexOf(phrase) > html.indexOf('Choisis ta version'));
  assert.ok(html.includes('compte avec accès à Copilot'));
});
test('Refuse les brouillons, préversions et versions non numériques', () => {
  for (const invalid of [
    { draft: true },
    { prerelease: true },
    { tag_name: 'v2.0.0-rc' },
    { tag_name: '"><script>' },
  ]) {
    assert.throws(() => releaseData({ ...fixture(), ...invalid }), /stable/);
  }
});
test('Refuse un lien externe ou un fichier manquant, vide ou en cours de transfert', () => {
  for (const change of [
    { size: 0 },
    { browser_download_url: 'https://example.com' },
    { state: 'open' },
    { name: 'archive' },
  ]) {
    const release = fixture();
    Object.assign(release.assets[1], change);
    assert.throws(() => releaseData(release), /mac-arm64/);
  }
  assert.throws(() => render('{{other}}', fixture()), /Variable/);
});
test('La visite propose deux liens directs vers la capture et un texte accessible', () => {
  const html = render(template, fixture());
  const first = html.match(/<img id="preview" src="([^"]+)"/)?.[1];
  assert.ok(first);
  for (const id of ['zoom-in', 'expand']) {
    assert.ok(html.includes('<a id="' + id + '" href="' + first + '"'));
  }
  assert.match(html, /aria-describedby="description"/);
  assert.match(html, /id="description" role="status"/);
  assert.match(html, /<main id="contenu" tabindex="-1">/);
});
