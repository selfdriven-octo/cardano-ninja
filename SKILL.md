---
name: cardano-ninja-website
description: Build and maintain cardano.ninja (v2 "protector" look, zero-dependency single page, agent-native interface). Read before editing docs/index.html, agent.json or llms.txt.
---

# cardano.ninja v2

Repo: github.com/selfdriven-octo/cardano-ninja. GitHub Pages serves `docs/` (CNAME www.cardano.ninja).

## Files

| Path | Purpose |
|---|---|
| `docs/index.html` | The whole site. Inline CSS + JS, no libraries. Replaces landkit, jQuery, entityos util bundles (safe to delete `docs/css`, `docs/js`, `docs/fonts` once live; keep `docs/images/cardano.png` for the favicon). |
| `docs/agent.json`, `docs/.well-known/agent.json`, `docs/.well-known/agent-card.json` | A2A AgentCard, protocolVersion 0.3.0. Three identical copies. |
| `docs/llms.txt` | Plain-text briefing, including the check algorithm for agents without a browser. |
| `docs/.nojekyll` | Required, otherwise Pages drops `.well-known/`. |
| `data/cardano-ninja.json` | Alert data (unchanged schema). CC0. |
| `scripts/build-feed.mjs` | Zero-dependency Node 18+ feed builder. `node scripts/build-feed.mjs <out> [--from <dir>]`. |
| `data/cardano-keywords.json` | `keywords` (substring match on host = Cardano-related) and `allow` (never listed). |
| `.github/workflows/feed.yml` | Daily cron + manual run. Builds the feed and force-pushes it to the orphan `feed` branch. |
| `feed` branch | Generated: `meta.json`, `cardano.json`, `all/00..ff.txt`. Never edit by hand. |

## Critical rules

- Verdict vocabulary is fixed: `blacklisted`, `lookalike`, `known`, `unknown`. It appears in index.html (`NOTE`, `VT`), agent.json and llms.txt. Change all three together.
- `unknown` is amber, never green. Not listed is not a clearance. Do not add a "safe" verdict.
- Blacklisted domains are rendered as text with `[.]`, never as links.
- All list data goes through `esc()` before `innerHTML`. Third-party JSON is untrusted.
- Site is single-theme (dark) by choice. Colours and fonts are the tokens in `:root`. Cyan `--shield` is the accent; `--threat`, `--warn`, `--clear` are semantic only.
- Header mark is the official Cardano logo (docs/images/cardano.png, downscaled and inlined as a CSS mask on `.brand .mark`) tinted with `--shield`. Do not redraw it.
- Fonts: Chakra Petch (display), IBM Plex Sans (body), IBM Plex Mono (data). Google Fonts.

## Data flow

1. Boot from the embedded snapshot in `<script id="ninja-snapshot">` (blacklist + whitelist + alerts, with `asOf`). Page is complete with no network.
2. Fetch live blacklist, whitelist, alerts from raw.githubusercontent.com (8 s timeout). On success the header pill turns "Lists: live". On failure the snapshot stays.
3. The website feed (`feed/cardano.json`, `feed/meta.json`) loads independently of CardanoShield; either can fail without the other.
4. The embedded snapshot is a fallback only; refresh it occasionally by pasting current `blacklist.json`, `whitelist.json`, alerts and `feed/cardano.json` into `#ninja-snapshot`.

## Website feed and the "Cardano only" switch

- CardanoShield's blacklist stopped changing on 2025-10-10, so fake websites also come from PhishDestroy destroylist (MIT; primary + community lists) and MetaMask eth-phishing-detect (DBAD). ScamSniffer is deliberately excluded (GPL-3.0 vs CC0 data). No maintained open source of scam token policies was found (Minswap's suspicious-tokens list last changed Dec 2024).
- `cardano.json` = any host from any source containing a keyword. `all/` = PhishDestroy primary + MetaMask only (the 1.2M community list is used for the Cardano extract but not sharded).
- Switch on (default, `scope="cardano"`): CardanoShield + `cardano.json`, all in memory, synchronous. Switch off (`scope="all"`): additionally fetch `feed/all/<hh>.txt` for the host and each parent domain. Only websites are affected.
- `shard()` and `host()` exist in both `docs/index.html` and `scripts/build-feed.mjs` and must stay identical (FNV-1a 32-bit, low byte, 2 hex digits).
- The builder exits non-zero and publishes nothing if a source is unreachable or below its `min` size, so a bad upstream day leaves yesterday's feed in place.
- The feed branch is one force-pushed commit: no history growth. Repo setting needed: Actions > Workflow permissions > Read and write.
- Scope choice persists per browser in `localStorage["ninja-scope"]`.

## Agent interface

- `window.ninja`: `ready` (Promise), `check(v)` (sync, Cardano scope), `checkAll(v)` (Promise, all scope), `scope()`, `setScope(v)`, `alerts()`, `rules()`, `lists()`, `status()`, `run(line)`, `runAsync(line,{scope})`, `endpoints`.
- Console commands (same parser as `ninja.run`): `check <v>`, `scope cardano|all`, `alerts`, `rules`, `status`, `agent`, `help`. A bare value is a check.
- Human / JSON toggle re-renders the last result; JSON is exactly what `ninja.run` returns.
- `/?q=<value>` runs a check on load.
- Hooks for browser agents: `#ninja-input`, `#ninja-form`, `#ninja-out`, `[data-ninja-action="run"]`.

## Check algorithm (keep in sync with llms.txt)

stake1… exact in `blacklist.stake` then `whitelist.stake`; addr1… exact in `whitelist.address`; ≥56 hex → first 56 against `blacklist.policies` values; host → exact/parent-domain against `blacklist.domains` and feed `cardano.json`, then `whitelist.domains`, then lookalike (strip TLD + hyphens; edit distance ≤1, ≤2 when name ≥7 chars, or contains a whitelisted name ≥5 chars); otherwise token name substring against `blacklist.policies` keys.

## Gotchas

- `blacklist.domains` contains at least one full URL (`https://cardanotokens.xyz/pepewif/`); `host()` normalises it.
- Alert dates are `DDMMMYYYY` (`10DEC2023`); `alertDate()` formats them. Alerts may have no `title`.
- `asOf` / `dataAsOf` means the date of the last commit to `config/blacklist.json` (not the repo's last commit, and not fetch time). Live mode reads it from the GitHub commits API; `stale()` flags 3+ months. As of Nov 2026 the blacklist was last changed 2025-10-10.
- `cardano-shield/config/tokenRegistry.json` is a Git LFS pointer. Not used.
- Rules content lives in the `RULES` array (rendered into the page and returned by `ninja.rules()`); llms.txt carries a short form.
