# Peel & Steal: the rules

2–8 players, each on a phone, 8 sealed boxes per game. The server enforces every rule below (`server/scoring.ts`, `server/room-manager.ts`); the numbers live in `shared/protocol.ts`.

## Money and score

- Every player starts with **10 ribbons**. Ribbons are the only money.
- Score = the shelf's worth + the ribbons still in hand.
- Shelf worth: Common **3**, Rare **5**, Secret chase **10**, Cursed **−5**.

## Reading a box

The server draws two tells for every box (`shared/box-tells.ts`); neither settles it alone.

- **Weight**, shown to everyone on a light-to-heavy scale. Commons are light (about 1.0 lb), rares heavier (1.8), the secret chase heaviest (2.6). A cursed gift is heavy too (2.2, widely spread): that is the trap.
- **Shakes**, up to 3 per player per box, heard only by the one who shook. A plain shake is a **rustle** (usually a common), a **clunk** (usually a rare) or a **thud** (usually something heavy: the chase or a curse). The tells split those two: a **sparkle** (half the shakes of a chase, rarely anything else) or a **groan** (half the shakes of a curse, rarely anything else). Under the shakes, one sentence says what they add up to. The table sees **who** shook and how many times (a dot per shake, on the TV and the phones, and again next to the bids at the reveal), never what they heard; each of a player's shakes rattles the box harder than the last.

The sealed tag shows the series line (Cozy, Tech, Treat) but never the number, so it gives nothing away.

## A round

1. **Bid (22 s, 3 s once every connected person has locked in).** A sealed box shows its series, weight, rattle and one clue; each player may shake it up to three times. Each player taps a bid of 0–5 ribbons (0 is a pass), never more than they hold. The table sees who has locked in, never the amounts.
2. **Who takes it.**
   - One top bid: that player takes the box and pays the bid.
   - Tied top bids: a **tear race**. The tied players get the tear strip; the first to tear it open keeps the box and pays. If nobody tears in 3.5 s, one of them is drawn.
   - Nobody bid: the **raccoon runs off with it**. Nobody gets it, nobody pays.
3. **Reveal.** The gift, its worth and every bid are shown. A 5.5 s stamp window (the first second belongs to the box-opening light) opens when a stamp can be used. The host may go on after it; otherwise the next box opens by itself 12 s later (it waits while nobody is connected).

## The stamp (one per player per game)

- **Snatch** a Common, Rare or Secret chase: pay its owner what they paid **plus one** and take it. First stamp wins; there is one snatch per box.
- **Pass the curse:** whoever ends up with a cursed gift may stamp it onto any other player. It cannot be snatched.

## End

After box 8 the richest score wins; equal scores share the place and the crown. Awards: Bargain Hunter (best worth-for-price on one box, at least 3), Big Spender (most ribbons spent, at least 6), Smooth Bandit (most valuable snatch), Hot Potato (passed a curse), Cursed Magnet (went home with one). The haul receipt lists every gift with its worth and price, the ribbons kept and the total.

## Host

- The host seat survives a dropped connection for 20 s. After that it passes to another connected player, and the table's creator takes it back on return.

## Bots

Up to 3 bots. A bot reads a box exactly as a person can: the weight and its own one to three shakes, plus a small bonus for boxes it likes. It paces its ribbons over the rounds left, usually snatches only when the gift is worth at least 2 more than the price (1 more if it likes the gift), and not every time, and stamps a curse onto the leader.
