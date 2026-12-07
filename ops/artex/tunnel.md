# Reaching the ARTEX UI without exposing it

`ARTEX_BIND_ADDR=127.0.0.1` — the UI listens only on the VPS's loopback. To
reach it from your laptop:

## Option A — SSH tunnel (the default; nothing else)

```bash
ssh -L 8787:127.0.0.1:8787 you@your-vps
```

Leave that session open. In your browser, go to `http://127.0.0.1:8787`. The
URL bar looks like localhost; the traffic travels the SSH tunnel to the VPS.

Close the SSH session, the UI is unreachable again.

## Option B — Tailscale (only if your laptop and VPS are already on it)

Install Tailscale on the VPS, `tailscale up`, then reach the UI at
`http://<vps-tailscale-name>:8787`. Scope the auth key to a tag so only your
nodes can see it.

Do **not** do either of these:

- Change `ARTEX_BIND_ADDR` to `0.0.0.0`. ARTEX must keep binding to loopback;
  the MITM proxy on `:8788` especially must never face the internet.
- Expose ARTEX's port directly, or put any **unauthenticated** reverse proxy in
  front. A pentesting tool's login page does not belong naked on the internet.

The one supported public path is the bundled `caddy` service, and only because
it is gated by a **client certificate** (mutual TLS, see `make-client-cert.sh`
and the README's "Access gate"): Caddy refuses the handshake without your cert,
so ARTEX is never actually naked on the internet. ARTEX itself still binds
loopback; Caddy reaches it over the private docker network.

## Troubleshooting

`Connection refused` — the stack didn't come up. Run `docker compose ps`; if
`artex` is `restarting`, `docker compose logs artex` tells you why. Usually the
LLM key is missing or the Postgres password has a character Compose read as
a variable (write `$$` for a literal `$`).

`Bad Gateway` — the UI came up before Postgres finished migrating. Give it
30 seconds and refresh.

`Where is the setup token?` — the first boot printed one line; grep for it:

```bash
docker compose logs artex | grep "Setup token"
```

If that returns nothing, the DB already has a user account — use that, or
reset with:

```bash
docker compose exec -T postgres psql -U artex -d artex -c \
  "TRUNCATE users RESTART IDENTITY CASCADE"
docker compose restart artex
```
