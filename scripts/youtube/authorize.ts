// @polsia:user-owned — autorizza UNA VOLTA l'automazione a pubblicare sul tuo canale YouTube.
// Da eseguire sul TUO computer (serve il browser), non su GitHub:
//
//   YOUTUBE_CLIENT_ID=... YOUTUBE_CLIENT_SECRET=... node scripts/youtube/authorize.ts
//
// Apre (o stampa) il link di consenso di Google, riceve la risposta su http://127.0.0.1:53682 e
// stampa il REFRESH TOKEN da salvare come secret YOUTUBE_REFRESH_TOKEN nel repository GitHub.
// Permesso chiesto: solo «youtube.upload» (caricare video), niente lettura o cancellazione.
// Il token non va mai incollato in chat né messo nel codice.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';

const PORT = 53682;
const REDIRECT = `http://127.0.0.1:${PORT}/`;
const SCOPE = 'https://www.googleapis.com/auth/youtube.upload';

const clientId = process.env.YOUTUBE_CLIENT_ID?.trim();
const clientSecret = process.env.YOUTUBE_CLIENT_SECRET?.trim();
if (!clientId || !clientSecret) {
  console.error('Imposta YOUTUBE_CLIENT_ID e YOUTUBE_CLIENT_SECRET (client OAuth «App desktop»).');
  process.exit(1);
}

const state = randomBytes(16).toString('hex');
const url = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
  client_id: clientId,
  redirect_uri: REDIRECT,
  response_type: 'code',
  scope: SCOPE,
  access_type: 'offline',
  prompt: 'consent',
  state,
})}`;

const server = createServer(async (req, res) => {
  const params = new URL(req.url ?? '/', REDIRECT).searchParams;
  const code = params.get('code');
  if (!code || params.get('state') !== state) {
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Risposta non valida: riprova dal link nel terminale.');
    return;
  }
  const token = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: REDIRECT,
      grant_type: 'authorization_code',
    }),
  });
  const data = (await token.json()) as { refresh_token?: string; error?: string };
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  if (!data.refresh_token) {
    res.end('Google non ha dato il refresh token: guarda il terminale.');
    console.error(`Errore: ${data.error ?? 'nessun refresh_token'}. Togli l’accesso dell’app su myaccount.google.com/permissions e riprova.`);
  } else {
    res.end('Fatto: torna al terminale e copia il token in GitHub. Puoi chiudere questa pagina.');
    console.log('\nREFRESH TOKEN (salvalo come secret YOUTUBE_REFRESH_TOKEN su GitHub, non condividerlo):\n');
    console.log(data.refresh_token);
  }
  server.close();
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('Apri questo link, accedi con l’account del canale YouTube e consenti:\n');
  console.log(url);
});
