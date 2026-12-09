import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { WindowKind } from './bridge';

export const desktopScheme = 'kerai';
const origin = 'kerai://app';
const routes: Record<WindowKind, string> = {
  cockpit: '/',
  dashboard: '/dashboard',
  settings: '/settings',
  auxiliary: '/diff',
  tabs: '/tabs',
};

export const windowUrl = (kind: WindowKind) => origin + routes[kind];

export interface IpcSender {
  sender: { id: number; isDestroyed(): boolean; mainFrame: IpcFrame };
  senderFrame: IpcFrame | null;
}
interface IpcFrame {
  url: string;
  parent: unknown;
  detached: boolean;
  frameTreeNodeId: number;
  processId: number;
  routingId: number;
}

export function ownsIpcSender(
  event: IpcSender,
  windowContents: IpcSender['sender'],
  kind: WindowKind,
): boolean {
  if (event.sender !== windowContents || event.sender.isDestroyed() || !event.senderFrame)
    return false;
  const frame = event.senderFrame;
  const main = windowContents.mainFrame;
  return (
    frame.parent === null &&
    !frame.detached &&
    frame.frameTreeNodeId === main.frameTreeNodeId &&
    frame.processId === main.processId &&
    frame.routingId === main.routingId &&
    frame.url.split('#', 1)[0] === windowUrl(kind)
  );
}

export const dashboardActions = new Set([
  'ready',
  'resyncState',
  'dashboardVisible',
  'dashboardRefresh',
  'dashboardSave',
  'dashboardOpen',
  'dashboardFullscreen',
]);

export function externalUrl(input: string): string | undefined {
  if (input.length > 8_192 || /[\u0000-\u0020\u007f]/.test(input)) return;
  try {
    const url = new URL(input);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return;
    return url.href;
  } catch {
    return;
  }
}

export function containsPath(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
};
const assetDirectories = new Set(['assets', 'fonts', 'avatars', 'avatar-events', 'rewards', 'qg']);
const nativeAssets = new Set(['settings.js', 'diff.js', 'tabs.js', 'tabs.css', 'desktop.css']);

export function resourceForUrl(
  input: string,
): { area: 'webview' | 'native'; file: string } | undefined {
  // Match the raw path to reject encoded and unencoded dot segments before URL normalization.
  const match = input.match(/^kerai:\/\/app(\/[^?#]*)$/);
  if (!match) return;
  const raw = match[1];
  if (raw === '/' || raw === '/dashboard') return { area: 'webview', file: 'index.html' };
  if (raw === '/settings') return { area: 'native', file: 'settings.html' };
  if (raw === '/diff') return { area: 'native', file: 'diff.html' };
  if (raw === '/tabs') return { area: 'native', file: 'tabs.html' };
  const parts = raw.slice(1).split('/');
  if (parts.length < 2 || parts.some((part) => !/^[\w-][\w.-]*$/.test(part))) return;
  const [directory, file] = parts;
  if (directory === 'native' && parts.length === 2 && nativeAssets.has(file))
    return { area: 'native', file };
  const extension = path.posix.extname(parts.at(-1)!);
  if (!assetDirectories.has(directory) || extension === '.html' || !Object.hasOwn(mime, extension))
    return;
  return { area: 'webview', file: parts.join('/') };
}

const csp = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "worker-src 'self' blob:",
  "connect-src 'none'",
  'frame-src kerai://canvas',
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

export async function desktopResponse(
  request: Request,
  roots: { webview: string; native: string },
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD')
    return new Response(null, { status: 405 });
  const resource = resourceForUrl(request.url);
  if (!resource) return new Response(null, { status: 404 });
  try {
    const root = await realpath(roots[resource.area]);
    const file = await realpath(path.join(root, resource.file));
    if (!containsPath(root, file) || !(await stat(file)).isFile())
      return new Response(null, { status: 404 });
    const contents = request.method === 'HEAD' ? null : new Uint8Array(await readFile(file));
    return new Response(contents, {
      headers: {
        'Content-Type': mime[path.extname(file)] ?? 'application/octet-stream',
        'Content-Security-Policy': csp,
        'Cross-Origin-Resource-Policy': 'same-origin',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
