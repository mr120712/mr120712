// @polsia:user-owned — GET /api/music/home-tracks/chart: ascolti degli ultimi 30 giorni di ogni brano
// in evidenza, per la classifica «Brani più ascoltati» della Home (vedi featured-chart.server.ts).
// Pubblico e senza dati personali: solo `{ plays: { <id del brano>: numero } }`, in cache sulla CDN
// qualche minuto. L'elenco dei brani resta /api/music/home-tracks: la Home li ordina con questi numeri.
import 'server-only';
import { NextResponse } from 'next/server';
import { FEATURED_CHART_WINDOW_DAYS, featuredChartPlays } from '@/lib/music/featured-chart.server';

export const dynamic = 'force-dynamic';

const CACHE = 'public, max-age=0, s-maxage=300, stale-while-revalidate=600';

export async function GET() {
  try {
    const plays = await featuredChartPlays();
    return NextResponse.json(
      { windowDays: FEATURED_CHART_WINDOW_DAYS, plays: Object.fromEntries(plays) },
      { headers: { 'Cache-Control': CACHE } },
    );
  } catch {
    // Database non raggiungibile: la Home mostra i brani nell'ordine solito.
    return NextResponse.json(
      { windowDays: FEATURED_CHART_WINDOW_DAYS, plays: {} },
      { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=30' } },
    );
  }
}
