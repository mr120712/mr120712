// @polsia:user-owned — GET /api/ping: risposta minima per sapere se il server di Solco risponde
// (indicatore di connessione del sito) e da quale regione. Nessun dato utente, nessun database,
// mai in cache: ogni richiesta misura il percorso vero browser → funzione. `Server-Timing` dà
// il tempo interno (sempre ~0) così negli strumenti del browser si distingue la rete dal server.
import 'server-only';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export function GET() {
  const started = performance.now();
  const region = process.env.VERCEL_REGION ?? 'local';
  const body = { ok: true, region };
  const elapsed = (performance.now() - started).toFixed(1);
  return NextResponse.json(body, {
    headers: {
      'Cache-Control': 'no-store',
      'Server-Timing': `app;dur=${elapsed};desc="${region}"`,
    },
  });
}

export function HEAD() {
  return new NextResponse(null, { headers: { 'Cache-Control': 'no-store' } });
}
