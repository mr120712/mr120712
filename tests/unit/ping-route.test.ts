// @polsia:user-owned — GET /api/ping: risposta minima, mai in cache, con la regione.
// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { GET, HEAD } from '@/app/api/ping/route';

describe('/api/ping', () => {
  it('nessuna cache, Server-Timing e la regione', async () => {
    const response = GET();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('server-timing')).toMatch(/^app;dur=[\d.]+;desc="/);
    expect(await response.json()).toEqual({ ok: true, region: expect.any(String) });
  });

  it('HEAD senza corpo', () => {
    const response = HEAD();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});
