// @polsia:user-owned — vecchi link di invito: il programma premi non c'è più. Portano alla
// registrazione senza ricordare alcun codice, e cancellano un eventuale codice rimasto.
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const response = NextResponse.redirect(new URL('/signup', request.url), 302);
  response.cookies.set('solco_ref', '', { path: '/', maxAge: 0 });
  return response;
}
