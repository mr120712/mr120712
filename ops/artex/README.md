# ARTEX — pentesting the Solco staging preview from your VPS

A deployment bundle for running [ARTEX](https://github.com/BaaRai/ARTEX) on a VPS
**you control**, scoped to a **staging preview of Solco** — never production,
never third-party hosts.

ARTEX is an autonomous offensive agent: a planner, workers, real exploit tools,
and a recording MITM proxy. Keep it on infrastructure where you own the AUP and
pointed at hosts you own. Pointed anywhere else, you're in unauthorized-access
territory, no matter who hit you first.

## What this folder is

- `docker-compose.yml` — a locked-down ARTEX + Postgres stack (localhost bind,
  tight budgets, quiet noise profile, update check off).
- `.env.example` — the only knobs you set: Postgres password, the LLM key, and
  the staging host that is the *only* allowed target.
- `scope.json` — the scope seed ARTEX imports on first boot (one asset: your
  staging host). You cannot widen this from the UI without re-importing.
- `bootstrap.sh` — one script that installs Docker (if missing), writes `.env`
  from prompts, pulls the ARTEX source at the latest release tag (auto-discovered
  each run; `ARTEX_REF=main` opts in to post-release fixes, `ARTEX_REF=vX.Y.Z`
  pins), and starts the stack.
- `tunnel.md` — how to reach the UI without exposing it to the internet (SSH
  tunnel; never `0.0.0.0`).

## What you do, step by step

### 1. Make the VPS you'll use

A plain Ubuntu 24.04 VPS, 2 vCPU / 4 GB RAM / 40 GB disk is enough. Keep it on
an account separate from your personal one if you can; some providers flag
pentest tooling in abuse scans regardless of where it's aimed.

### 2. Make the staging preview of Solco

On Vercel, open the Solco project → Deployments → the branch
`claude/huggingface-deepseek-space-demo-3r1sz8` already has previews. Pick a
preview URL, e.g. `solco-git-your-branch.vercel.app`. That host — and only that
host — is the target.

If the preview shares a database with production, stop here and either (a) seed
a throwaway preview Postgres, or (b) scope ARTEX to look only, not write (no
exploit tools that create/modify rows). Exploits on a shared DB can corrupt
real users' data.

### 3. Run the bootstrap on the VPS

```bash
ssh you@your-vps
curl -fsSL https://raw.githubusercontent.com/mr120712/mr120712/claude/huggingface-deepseek-space-demo-3r1sz8/ops/artex/bootstrap.sh -o bootstrap.sh
less bootstrap.sh       # read it before running anything from the internet as root
bash bootstrap.sh
```

The script asks for three things: the staging host (`solco-git-....vercel.app`),
an LLM key (Anthropic or OpenAI), and a Postgres password. It writes those to
`.env` and starts the stack. Nothing listens on the public interface.

### 4. Reach the UI — two ways

**A. SSH tunnel (no public exposure):**

```bash
# from your laptop
ssh -L 8787:127.0.0.1:8787 you@your-vps
# then visit http://127.0.0.1:8787 in your browser
```

**B. Public host behind the client-certificate gate (mutual TLS):** if you run
the `caddy` service (public `ARTEX_PUBLIC_HOST`), the gate is a client
certificate, not a password. Before the first `docker compose up`, create the
CA and your browser cert:

```bash
cd ops/artex
./make-client-cert.sh            # writes client-ca.crt + artex-client.p12
# import artex-client.p12 into your browser/OS keychain (steps printed by the script)
docker compose up -d
```

Now `https://<ARTEX_PUBLIC_HOST>` only completes the TLS handshake for a browser
holding a cert signed by your CA — no cert, connection refused, no login page
exposed. See **Access gate** below. Keep `client-ca.key` **off the VPS**.

On first visit, the setup page asks for a one-time token printed in the logs:

```bash
docker compose logs artex | grep "Setup token"
```

### 5. In the UI, confirm the scope

- Assets: only the staging host from `scope.json`. If anything else appears,
  delete it before starting a task.
- System → Settings → Noise profile: **quiet**.
- System → Settings → Worker count: **2**.
- Intercept: turn **approval-required on** for anything that writes
  (POST/PUT/DELETE/PATCH on your staging site), at least for the first run.

### 6. Run a task

A good first goal is bounded and defensive-flavoured:

> "On `solco-git-....vercel.app`, inventory public routes and reachable `/api`
> endpoints. Report missing authentication, CSRF (`sameOrigin`) on mutating
> handlers, open CORS, exposed debug surfaces, and leaking error messages.
> No writes. No credential bruteforcing. Report only."

Review findings in the UI. Fix them in Solco. Re-run the task.

### 7. Feeding findings back to Skynet (optional, later)

Once you trust the output, I can add a `POST /api/admin/skynet/artex-finding`
handler to Solco that takes an ARTEX finding JSON (owner-only, same-origin
sameOrigin not applicable because it's a cross-origin service; secured by the
same `SPACE_CHAT_API_KEY` pattern) and tightens the Skynet scanner rules
accordingly. Say the word and I'll build it. Offense stays on the VPS;
defense faces the internet.

## LLM mode: bridge (default) vs OpenAI/Anthropic direct

`bootstrap.sh` asks for an **LLM mode**:

- **`bridge`** (default, recommended) — routes the planner through the
  subscription-backed `claude-bridge` sibling (cheapest; one
  `docker compose exec claude-bridge claude login` after boot).
- **`openai`** — OpenAI **direct**, Chat Completions. Use for `gpt-4o`,
  `gpt-4.1`, other non-reasoning models.
- **`openai-responses`** — OpenAI **direct**, Responses API. Use for **GPT-5 /
  o-series** reasoning models — they reject Chat Completions' `max_tokens`, so
  plain `openai` fails on them.
- **`anthropic`** — Anthropic direct with a real `sk-ant-` key (no bridge).

Direct modes set `ARTEX_LLM_BASE_URL=` **empty** so ARTEX calls the provider's
public endpoint; only `bridge` keeps the container URL. The key lives **only**
in the VPS `.env`, never in git. To flip an existing install to OpenAI direct
without re-running bootstrap, edit `.env`:

```
ARTEX_LLM_BASE_URL=            # empty = direct to api.openai.com
OPENAI_API_KEY=sk-...          # real key, this file only
ARTEX_LLM_PROVIDER=openai-responses   # GPT-5/o-series; 'openai' for gpt-4o
ARTEX_LLM_MODEL=gpt-5-mini             # cheap reasoning tier; gpt-5 for more power
```

then `docker compose up -d`. **Direct mode has no bridge cost floor or cache** —
every planner call is billed per-token, so keep `ARTEX_TASK_BUDGET_*` tight.

## Prompt caching (cutting input cost)

The planner re-sends a large, mostly-identical system prompt on every call.
Provider **prompt caching** charges a repeated prefix at a fraction of the input
price (Anthropic: ~0.1x read vs 1.25x/2x to write; OpenAI caches automatically),
but only when the prefix is **byte-identical** across requests. ARTEX ships a
flag for exactly this — `ARTEX_CACHE_PREFIX=1` (on by default in this bundle) —
which splits the worker system prompt at its first per-run volatile segment so
the static part stays stable and cache-eligible. Set it to `0` for the legacy
layout.

Where it pays off:

- **OpenAI direct (`gpt-5-mini`)** — OpenAI caches long repeated prefixes
  automatically; the stable prefix turns most per-call input into cache reads.
  This is the biggest real-money saver in direct mode.
- **Anthropic direct** — ARTEX's client marks the cacheable prefix; reads bill at
  ~0.1x. Combine with tight budgets.
- **Bridge (subscription)** — the subscription is flat-rate, so there is no
  per-token bill to cut, but a stable prefix still raises hit rates on the
  bridge's own 24h cache and on the SDK's internal caching.

No extra key or config beyond `ARTEX_CACHE_PREFIX=1` — it's already wired into
`docker-compose.yml` and `.env.example`.

## Access gate (client certificate / mutual TLS)

The internet-facing guard is **not** ARTEX's web sign-in — it's a client
certificate at Caddy. Why: a login form on the public internet can be brute
forced, phished, or hit by an auth bypass in the app; a mutual-TLS gate can't be
any of those. Caddy refuses the TLS handshake outright unless the browser
presents a cert signed by your private CA, so nothing behind it (login page,
`/api/*`, the UI, the `:8788` MITM proxy) is even reachable without the key.

- **Set up:** `./make-client-cert.sh` creates `client-ca.crt` (mounted into
  Caddy) and `artex-<device>.p12` (import into the browser). Run it again per
  device: `./make-client-cert.sh phone`.
- **ARTEX's own JWT login stays** as a second, internal layer — it lives in
  ARTEX's Go code and protects every API route; it is not removed (and can't be
  from this bundle). After the cert gate you log in to ARTEX once with the setup
  token; the cert is what actually keeps the internet out.
- **Keep `client-ca.key` off the VPS.** Only `client-ca.crt` belongs on the
  server. Both, plus the `.p12` bundles, are gitignored — never commit them.
- **Revoke:** delete `client-ca.*`, re-run the script, `docker compose restart
  caddy`, re-import the new `.p12`. Every old device is locked out.
- **Renewal unaffected:** Let's Encrypt uses the HTTP-01 challenge on port 80,
  which carries no client cert, so keep port 80 open (compose already maps it).

If you don't run the `caddy` service at all, use the SSH tunnel (option A) and
there is no public surface to gate.

## What is deliberately off

- `ARTEX_BIND_ADDR=127.0.0.1` — the UI is never on the public interface. Reach
  it over SSH tunneling (`tunnel.md`).
- `ARTEX_UPDATE_CHECK=` (unset) — no update banner, no GitHub ping.
- `ARTEX_NOISE_PROFILE=quiet` — 2 req/s per host, 1 in flight. Even on your
  own preview, pounding it is wasteful and masks real timing bugs.
- `ARTEX_TASK_BUDGET_TOKENS=200000` — one task can't run away with your LLM
  spend.
- No `extension/` in this bundle. The browser capture extension is a
  separate step; load it from the ARTEX checkout on your laptop if you need
  authenticated-flow capture, not from this VPS.
- No S3 archive. Findings stay on the VPS disk until you export them.

## What to keep an eye on

- **Ensure target lock.** If Vercel changes the preview URL, update
  `ARTEX_TARGET_HOST` in `.env` and re-import `scope.json`. The UI also lets
  you add assets; don't.
- **Rotate LLM keys**. The key lives in the VPS `.env`. If the VPS is ever
  shared or snapshotted, rotate it.
- **Delete after each engagement.** `docker compose down -v && rm -rf data/
  keys/` wipes the whole state. Spin up fresh for the next pass.
