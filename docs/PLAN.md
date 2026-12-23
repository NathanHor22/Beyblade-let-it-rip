# Let It Rip: how the game works

This started as the plan. It now describes what is built, with the real numbers from the code. What is left to do is at the end.

## 1. Main decisions

| Topic | Decision | Why |
|---|---|---|
| Screens | One shared big screen, phones are controllers only | Everyone watches one fight, and phones never render 3D |
| Game type | Free-for-all, 2–4 players, bots fill empty seats | Fits four players. 2v2 and a boss mode can come later |
| 3D | Blender makes the models, Three.js draws them live | Blender cannot run a web game itself |
| Who runs the match | The big-screen browser | One display, so no server physics to sync |
| Vercel | Hosts the site | Static files, simple deploys |
| Cloudflare | One Durable Object per room | Room codes, live connections, reconnects |
| Physics | Small custom simulation | Arcade feel needs control over every bounce |
| Accounts | None | Scan and play. Builds are saved on the phone |

## 2. A session

1. Open the site on a laptop or TV and choose **Open the pit**. It shows a QR code and a 4-letter code.
2. Players scan, build a blade and tap **Ready**. That tap also turns on motion sensors and sound.
3. The first player to join, or the big screen, starts the fight.
4. If anyone is new, a **lesson** comes first: launch, steer, dash, special, then how to win. Everyone practises on their own blade and nobody can be knocked out.
5. **Aim** by tilting during the countdown, then **rip** by yanking the phone on "RIP!".
6. **Fight.** Bot rounds take about 30 seconds.
7. **Three rounds, most points wins.**

Players can change parts between rounds. A dropped phone has 10 seconds to come back to its seat.

Someone who scans during a match builds a blade straight away and takes over a bot's seat, and its points, at the next round.

If the lead is shared after round three, a tie-break round follows. Whoever leads after it wins.

### The lesson

| Move | Done when | Moves on anyway after |
|---|---|---|
| Yank to launch | Your blade is in the pit | 10 seconds past "RIP!" |
| Tilt to steer | You rolled over three lights in your colour | 30 seconds |
| Jab to dash | Two dashes | 20 seconds |
| Twist for your special | It went off. It is charged for you | 20 seconds |
| How to win | A card with the scoring | 12 seconds |

The big screen explains each move with an animated phone and ticks players off. Each phone names the move and says when you got it. A phone remembers that it has seen the lesson. The big screen or the first player can skip it, and **How to play** in the lobby runs it again, even for one person alone.

## 3. Controls

There are no on-screen buttons during a match.

| Motion | Action |
|---|---|
| Tilt | Blade goes that way on the big screen. Nothing under 4°, full speed at 25° |
| Quick jab in any direction | Dash that way |
| Twist the phone flat, like a key | Fire the special when the meter is full |
| Yank on "RIP!" | Launch |

- Miss the rip by more than 1.6 seconds and the blade launches itself weakly. The phone says **Late**, then gives you control.
- However the phone is held at the countdown becomes "flat".
- Tilt is measured against gravity, so it does not drift.
- Steering pauses for 0.18 seconds during a jab or twist, so the gesture does not throw the blade off course.
- A phone with no sensors, or a player who refuses them, gets a drag-to-steer screen instead.
- iPhone browsers cannot vibrate, so nothing depends on vibration.

## 4. Combat

**Spin is health and fuel.** A rip gives 600 to 1000. At zero you are out.

| Source | Spin change |
|---|---|
| Passive loss | about −6 per second, less with the Needle tip |
| Hard steering | up to −3 per second more |
| Dash | −40, or −25 with Wind |
| Clean full-speed hit | about −13 to the target, up to −5 to the attacker |
| Overtime, after 40 seconds | Passive and steering loss ×4 |

Single hits are small because blades trade over 30 real hits in an average duel.

| Finish | How | Points |
|---|---|---|
| Spin-out | Rival reaches zero | 1 |
| Ring-out | Knocked through one of three gaps in the wall. Weak blades go through more easily | 2 |
| Burst | Heavy hit on a rival with under 120 spin. The blade flies apart | 3 |

Points go to the last player who hit the target within 3 seconds. The last blade spinning gets 1 more.

The special meter starts at 20 of 100 and gains 5 per second, plus more for giving and taking hits.

## 5. Blade building

3 cores, 4 rings, 3 discs, 4 tips, 4 elements and 2 spin directions make 1,152 blades. All numbers live in [parts.ts](../packages/game/src/parts.ts).

| Core | Effect | Catch |
|---|---|---|
| **Leech** | For 4s, hits steal 75% of the spin they remove, or 95% from a blade spinning the other way | Useless unless you connect. Cannot go above 1000 |
| **Overdrive** | +50 spin, +28% top speed and +15% damage for 4s | Then 3s of burnout with half steering |
| **Wild** | For 5s, bounces off everything for double damage. Cannot be ringed out | Burns 8 more spin per second, and steering drops 60% |

| Element | Perk |
|---|---|
| **Fire** | Big hits burn for 3 spin per second over 3s |
| **Wind** | Dash costs 25 spin instead of 40 |
| **Lightning** | Special charges 50% faster |
| **Frost** | Big hits cut steering by 30% for 1.3s |

**Balance:** `pnpm balance` plays 81,600 bot duels. Every part wins between 46% and 53% of them. Bots are not people, so expect to retune after real playtests.

## 6. Look

**Real metal fighting machines.** Flat like a gasing, packed with moving parts, and rusty and beaten up like the robots in *Real Steel*.

| Part | Moves when |
|---|---|
| Gears | Always. They slow as spin drops |
| Spin lights and floor ring | Show remaining spin |
| Pistons | Push out on a dash, slam back on a hit |
| Iris | Opens when the special is ready |
| Spring tip | Squashes on landing and heavy hits |
| Armour plates | Shake loose with damage, then tear off |

- **Metal:** one shader draws rust, chipped paint, bare edges, frost and heat. Damage uncovers more rust and bare steel as the match goes on.
- **Fire and dust** are flipbooks from a small fluid simulation, [flame_sim.py](../art/flame_sim.py). Loose flames are placed by blade speed and spin direction. Behind a fast fire blade they join into one ribbon, [trail.ts](../apps/web/src/host/trail.ts).
- **Wind** is a torn, turning column of vapour carrying grit and rust flakes.
- **Spin speed on screen** is slower than real, so the machinery stays visible.
- **Colour always means who.** Seats are red, yellow, green and purple. The blade, its floor ring, name tag, sparks, fire, ice and lightning all wear the player's colour, and so does the whole phone. The element only decides the shape of the effect.
- **The pit is silver-blue** and stays quiet, so nothing in it can be mistaken for a player. That is why no seat is blue or white. The four colours were picked to stay apart for colour-blind players too, and every blade also carries a name.
- **Camera** never turns during a fight, because that would break tilt steering.
- **Settings** include softer flashes and less shake. Softer flashes also calms every phone.
- **Flashing:** phones flash at most every 0.4 seconds. In a recorded match, the big screen never had more than three flashes a second over a quarter of the picture.

### Screens

The corner plates on the big screen and the gauge on the phone are Blender renders of rusty metal, [plates.py](../art/plates.py). Text, lights and the shutter are drawn live on top.

| On the plate | Shows |
|---|---|
| 16 lamps | Spin. They flicker when it is nearly gone |
| Warning lamp | The special. It pulses when ready and stays lit while it runs |
| Hanging from one bolt | Knocked out |

On the phone, the ring of lamps is spin, the shutter opens as the special charges, and the steel ball is your tilt.

Everything else, from the title sign to the buttons, uses one kit of worn metal parts, [panels.py](../art/panels.py):

- **Grey steel** is a normal button. **Hazard yellow with two bolts** is the main one.
- **Your paint** marks what is yours or what you picked.
- **Lamps** show what is on, ready or tried.
- **Words use whole letters.** Stencil is for numbers and "Rip!", because a stencil L reads as "I." from across a room.

![The big screen](media/big-screen.jpg)
![The phone](media/phone.jpg)

## 7. Speed

| Budget | Now |
|---|---|
| Phone page | about 100 KB of code, 60 KB of fonts and 1.2 MB of pictures. No 3D |
| Big screen | about 290 KB of code, 3.2 MB of models, textures and pictures in a full match |
| Blade | about 28,000 triangles |

The game has four quality levels and steps down by itself when frames run slow. At 1080p:

| Graphics | Top level | What it settles on |
|---|---|---|
| RTX 3050 laptop | 60 fps | Top level |
| Intel UHD | 44 ms a frame | Level 1 at about 17.6 ms, close to 60 fps |

## 8. Network

```text
Phone 1–4  ──►  Cloudflare room (codes, relay)  ──►  Big screen, runs the match
     └────────  direct WebRTC link when the Wi-Fi allows  ────────┘
```

- Steering goes over the direct link when there is one, and through Cloudflare when there is not. Through Cloudflare it measured 26 ms typical and under 47 ms for 95% of messages, from one laptop.
- The room only accepts connections from the site in `ORIGINS`, limits how fast rooms can be created and joined, and closes after 3 idle hours.

## 9. Left to do

1. **Test on real phones.** Motion has only been tested with simulated sensor data and emulated phones, never in a hand. Tilt range, yank strength, and jab and twist detection will need tuning on an iPhone and an Android phone.
2. **Watch four people play.** Retune damage, round length and overtime afterwards.
3. **Test on poor and locked-down Wi-Fi.**
4. **Check the name before promoting it.** "Let It Rip" is the launch call Hasbro uses to sell Beyblade, and TOMY has filed "LET IT RIP!" as a US trademark for game software (serial 87230396). Whether that filing is still alive has not been checked. Fine for playing with friends, risky for a public launch. The name lives in one place, `GAME_NAME` in [protocol.ts](../packages/game/src/protocol.ts), plus the title sign, which `art/build.sh ui` renders from it.
5. Later: 2v2, more arenas, more parts, a boss mode, an own domain.

"Beyblade" belongs to someone else. Keep it out of the game itself. The public repository still has it in its name.

## 10. Research sources

- Gasing size, weight, rim and launch: [Taipei Times / AFP](https://www.taipeitimes.com/News/world/archives/2014/07/13/2003595011)
- Gasing pangkah combat and sound: [Asia News Network](https://asianews.network/keeping-traditional-malay-sport-gasing-pangkah-in-motion/), [Wikipedia](https://en.wikipedia.org/wiki/Gasing_pangkah)
- Beyblade parts, burst and gears: [Wikipedia](https://en.wikipedia.org/wiki/Beyblade), [Mall of Toys](https://malloftoys.com/blogs/news/burst-and-gear-system-in-beyblade-x)
- *Real Steel* robots: [fxguide](https://www.fxguide.com/?p=26069), [Core77](https://www.core77.com/posts/20822/Real-Steel-An-Inside-Look-at-Building-Robots)

No readable source gave exact gasing heights or official Beyblade part weights. Our proportions there are design choices.
