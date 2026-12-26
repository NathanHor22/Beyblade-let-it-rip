# Let It Rip

A spinning-top battle game for 2–4 players. One big screen, and every phone is a controller: yank to launch, tilt to steer. Three rounds, most points wins.

**Play:** open https://let-it-rip-game.vercel.app on a laptop or TV, then scan the code with your phones.

![Fire, frost and sparks in the pit](docs/media/burst.jpg)
![The phone screens](docs/media/phone.jpg)

## Controls

| Motion | Action |
|---|---|
| Yank on "RIP!" | Launch |
| Tilt | Steer |
| Quick jab | Dash |
| Twist flat, like a key | Special, when the meter is full |

The big screen opens with the Synapze ident from For Honors while the arena loads. Click or press a key to skip it.

The first time a phone joins, a short lesson plays before round one so everyone can try each move. **How to play** in the lobby runs it again.

On a computer you can test a phone page with `?touch`: drag to steer, space to rip or dash, E for the special.

## Run it

```sh
pnpm install
pnpm dev        # room server on 8787, site on 5173
pnpm test
pnpm typecheck
pnpm balance    # thousands of bot duels, prints win rates
```

Phones only allow motion sensors over HTTPS. Use the deployed site to test motion, or drag steering on the local one.

`node scripts/e2e.mjs [site] [folder]` plays a full match with one big screen, three phones and a bot, and saves screenshots. Add `--video` to record it. Run `npx playwright install chromium` once first.

## Deploy

```sh
pnpm deploy:room       # Cloudflare
vercel deploy --prod   # Vercel, from this folder
```

- The room only accepts the sites listed in `ORIGINS` in `apps/room/wrangler.jsonc`. Add any new address there, separated by a comma.
- The site finds the room at the address in `apps/web/src/shared/net.ts`. Override it with `VITE_ROOM_URL` when building.

## Rebuild the models and effects

Needs Blender 5 and Python with numpy, scipy and pillow.

```sh
PY=python bash art/build.sh all         # or effects, models, cards, ui
PY=python bash art/build.sh elements    # photos of the four elements, needs `pnpm dev` running
```

## Where things are

```text
packages/game   Combat, bots, scoring, parts and messages. No drawing or network code
apps/web        The site: src/host is the big screen, src/pad is the phone
apps/room       Cloudflare room server
art             Blender and effect scripts
docs/PLAN.md    How the game works, its numbers, and what is left
```
