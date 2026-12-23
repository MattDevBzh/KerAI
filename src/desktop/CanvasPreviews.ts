import { randomUUID } from 'node:crypto';
import { CANVAS_LIMITS } from '../shared/canvas';

/** Different origin, no files, no host API, no network. Only explicitly requested saved previews. */
export class CanvasPreviews {
  private entries = new Map<string, { key: string; html: string }>();
  create(key: string, html: string) {
    if (html.length > CANVAS_LIMITS.content) throw new Error('Aperçu trop volumineux.');
    for (const [url, entry] of this.entries) if (entry.key === key) this.entries.delete(url);
    while (this.entries.size >= 24) this.entries.delete(this.entries.keys().next().value!);
    const url = `kerai://canvas/${randomUUID()}`;
    this.entries.set(url, { key, html });
    return url;
  }
  has(url: string) {
    return this.entries.has(url);
  }
  response(request: Request) {
    const entry = this.entries.get(request.url);
    if (request.method !== 'GET' || !entry) return new Response(null, { status: 404 });
    return new Response(entry.html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy':
          "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; sandbox allow-scripts; frame-ancestors kerai://app",
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    });
  }
}
