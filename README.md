# PEEL & STEAL

**[Play it now: peel-and-steal.netlify.app](https://peel-and-steal.netlify.app)** (on your own: tap **Play solo**, then **Start**, and three bot guests fill the table)

A blind-box auction party game for 2 to 8 phones and an optional TV screen. Eight sealed boxes hit the table; you bid ribbons on gifts you cannot see, then tear them open, steal from each other and leave with a printable haul receipt.

![Real gameplay on the shared screen: a box opens, a 35mm film camera appears, and a player, Kasia, snatches it from Ala with the SNATCHED stamp](docs/media/hero.gif)

<table>
  <tr>
    <td width="25%"><img src="docs/media/still-1-phone-bid.jpg" alt="Phone: shake the box, read the clues, bid"></td>
    <td width="45%"><img src="docs/media/still-2-tv-table.jpg" alt="TV: who has locked in, never the amounts"></td>
    <td width="25%"><img src="docs/media/still-3-reveal-snatch.jpg" alt="Phone: the reveal, with a 4-second window to snatch"></td>
  </tr>
  <tr>
    <td align="center">Shake it, then bid</td>
    <td align="center">The table sees who locked in, not what</td>
    <td align="center">Reveal: snatch it for price + 1</td>
  </tr>
</table>

<p align="center"><img src="docs/media/still-4-haul-receipt.jpg" alt="The haul receipt, with a cursed gift at -5" width="280"><br>The haul receipt (also a PDF you can send).</p>

Built for **Netlify Unwrapped 2026, week 1** (holiday games, gifting; required primitive: Netlify Server). No award or placement is claimed here: the results were not out when this was published.

## Why this one

- **It is an auction, not a guessing game.** You never learn what is in a box. You price it from a weight bar, up to three shakes that only you hear, and one clue, and pay in a scarce currency (10 ribbons for 8 boxes). The fun is being wrong about the price, not about a trivia answer.
- **The server never sends what you must not see.** During a round it does not send other players' bids, the hidden gift, or what anyone else heard when shaking. The gift travels only once the box is open. There is a test that the clue sent to clients has no id, name, rarity or tagline in it.
- **Ties are physical.** Equal top bids start a tear race: the first of the tied players to rip the strip open keeps the box. If nobody tears in 3.5 s, one of them is drawn.
- **Stealing costs and curses travel.** Once per game you may snatch a gift for its owner's price plus one, or push a cursed gift (-5) onto someone else. A cursed gift is heavy too (the weight is noisy), so a heavy box can be a chase or a trap.
- **One person can play a full table.** Up to three bot guests read a box exactly as a human can (weight and their own shakes), pace their ribbons over the rounds left, usually snatch only when the gift is worth at least 2 more than the price (1 more if they like it), and stamp a curse onto the leader.
- **It leaves something behind.** Every human player gets a haul receipt listing each gift with its worth and price, the ribbons kept and the total.

## How a round goes

1. **Bid (22 s):** a sealed box shows its weight, a clue and your shakes. Everyone taps 0 to 5 ribbons in secret.
2. **Resolve:** top bid takes the box and pays; a tie is a tear race; no bids and the raccoon runs off with it.
3. **Reveal:** the gift and all bids are shown, and for a few seconds a stamp can be used (snatch, or pass a curse).
4. After box 8 the richest shelf plus ribbons kept wins, with a few awards.

Full rules and every number: [docs/rules.md](docs/rules.md).

## How it works

```mermaid
%% focus: server, store
flowchart LR
  subgraph phones["Phones (React)"]
    P1[Player 1]
    P2[Player 2 ... 8]
  end
  TV["Shared screen /tv/CODE<br/>(watches only)"]
  subgraph netlify["Netlify"]
    CDN[Static site<br/>Vite build]
    server["Netlify Server<br/>WebSocket + rules engine<br/>one authoritative instance"]
    store[("Netlify Blobs<br/>room state, 24 h TTL")]
  end
  CDN --> phones
  CDN --> TV
  P1 <-- "WebSocket: bids, shakes, stamps" --> server
  P2 <--> server
  TV <-- "read-only snapshots" --> server
  server -- "save after each change,<br/>reload after a restart" --> store
```

- **Netlify Server (WebSockets)** holds each room in memory and is the only referee: it validates every message, runs the timers, and builds a different snapshot for each player. The client only draws what it is sent. `netlify.toml` pins it to a single instance (`max = 1`) because a room lives on one instance.
- **Netlify Blobs** keep room state across deploys and restarts, with a 24 h expiry. A room loaded after a restart re-arms its timers, so a round does not freeze mid-game (covered by tests).
- **Static front end:** React 19 + Vite, no accounts. Sounds, art and fonts are static files with long cache headers; a small service worker caches the shell.
- **Where the code is:** `server/` (rules and rooms), `shared/` (protocol, box tells, gift catalog), `netlify/server/index.ts` (the Netlify entry), `src/` (UI), `scripts/local-dev-server.ts` (same server on plain Node + `ws` for local play).

## Run it locally

Needs Node 24 or newer.

```bash
npm ci
npm run build
npm run dev -- --static      # serves the build and the game server on http://127.0.0.1:8787
```

Open http://127.0.0.1:8787, tap **Play solo**, then **Start**. To watch on a "TV", open `/tv/<CODE>` in a second tab with the 4-letter code from the lobby. For UI work with hot reload, run `npm run dev` in one terminal and `npm run dev:vite` in another, then open http://localhost:5173. Other environment variables: `PORT`, and `ROOM_RATE_LIMIT` (lifts the 25-rooms-per-hour limit for automated checks; never set it in production).

To deploy your own copy: connect the repo to Netlify. `netlify.toml` already has the build command, the `/api/*` server path and the headers.

## Tests

```bash
npm run typecheck    # app and server, strict TypeScript
npm test             # 50 tests in 6 files, under a second
```

The 50 tests check the rules rather than the screens: ribbon bidding and scoring (whole bids only, ties, unclaimed boxes, snatch price + 1, curse -5, awards); the room manager through a full 8-round game, secrecy of bids and shakes, tear races, host hand-over, duplicate names and late joins; resilience (reload after a restart, a second tab taking a seat, invisible look-alike names, removed devices staying removed); the HTTP routes, including the request limits below; and the client logic for the end-of-game recap. They do not cover real browsers or phones.

`scripts/media.mjs` plays a real solo game in headless Chromium and saves the screenshots used in `docs/media`.

## Limitations

- Built in a hackathon week and never playtested with a real family around a real table; the target audience is inferred, not measured.
- A room lives on one server instance, so this is sized for parties, not thousands of tables.
- Room codes are 4 characters and there is no join password: anyone who guesses a code can join a lobby. Guessing is slowed, not prevented: room lookups are limited to 60 per minute per address and WebSocket connections to 120 per minute. Error reports are limited to 20 per minute per address (200 in total) and 8 KB. The lookup no longer returns the host's city. The limits are in memory, so they reset when the instance restarts.
- Whoever joins a lobby while nobody holds the host seat (a brand-new room before its creator connects, or after a dropped host's 20 s grace) becomes host.
- The tear race is timed by the player's phone sending "I tore it": a modified client could win ties by sending it at once. The design accepts this for a party game.
- UI is English only. Physical shake needs motion permission on iPhone; tap and drag always work. Not tested by the author on a wide range of real devices.
- Sound and art are AI-generated; see [ASSETS.md](ASSETS.md) before reusing them.

## Credits

Gift pictures, figurines and sounds were generated with ElevenLabs tools; the box art, mascot and ornaments with Seedream 5.5 via fal.ai; fonts are Fredoka and Space Mono (SIL OFL, text in `public/fonts/OFL.txt`). Prompts and a per-file record are in [docs/assets/provenance.json](docs/assets/provenance.json); the design language is written down in [DESIGN.md](DESIGN.md). Details and caveats: [ASSETS.md](ASSETS.md).

## Licence

Code: [MIT](LICENSE). The licence covers the source code only; images, sounds and fonts have their own terms, see [ASSETS.md](ASSETS.md).
