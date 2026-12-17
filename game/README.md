# Last Signal

An original 3D top-down browser game of hide and chase: one **hunter** against one to four **survivors**, on gothic night maps.
The survivors repair old radios to power the exit gates. The hunter catches them and ties them to balloon cages.

- Free to play and to host: no accounts, no servers to pay for. Multiplayer is peer to peer (WebRTC), with the free PeerJS broker used only to find each other by room code.
- 2 to 5 players (1 hunter + up to 4 survivors), or practice alone against bots. Empty seats can be filled with bots.
- Runs in desktop browsers (tested in Chromium; made for Safari and Chrome on a Mac).

This folder is a separate app from the notes app in the repository root. It has its own `package.json` and tests.

## Playing

- **Host:** press *Host a game* and send the 5-letter room code to your friends.
- **Join:** type the code and press *Join*.
- **Practice:** play alone with bots.

In the lobby, pick hunter or survivor, choose a character and a map, add bots to empty seats, then the host presses *Start*.

### Controls

| Key | Survivor | Hunter |
|---|---|---|
| WASD or arrows | Run | Move |
| Shift | Walk quietly (no footprints) | |
| E (hold) | Repair radio, rescue, heal, vault, drop a pallet, open a gate, jump into the hatch | Pick up a knocked-down survivor, put them in a cage, break a pallet, vault |
| Space or click | Hit the calibration zone while repairing | Attack |
| Q and F | Character ability, aimed with the mouse | Character abilities, aimed with the mouse |
| Space / A / D when carried | Struggle free | |
| Mouse wheel | Zoom | Zoom |
| H | Show or hide the help | Show or hide the help |

### Rules

- The hunter **wakes up 10 seconds** after the start. Until then the hunter sees a black screen with red gothic lines and cannot move.
- Survivors repair radios. One radio takes **70 seconds** alone. During repairs a dial appears: press Space when the needle is in the bright zone. A miss sets the radio back and makes noise.
- Radios needed: number of survivors + 1 (2 for one survivor, 5 for four). When they are done, the **exit gates** get power. Opening a gate takes 18 seconds, then survivors escape through the exit.
- A hit **wounds** a survivor; a second hit **knocks them down**. The hunter carries them to a **balloon cage**.
- Cage: **90 seconds** before it flies away the first time, **40 seconds** the second time, and the **third time is immediate**.
- **Rescue** from a cage takes **3 seconds** (the Balloon Seller takes 1). Healing a wounded teammate takes 8 seconds, a downed one 10.
- Hunter: swing wind-up 0.3 s; after a hit the hunter wipes the weapon for 2.5 s, after a miss recovers for 1.5 s. Picking up a downed survivor and putting them in a cage take 1 s each.
- **Roller coaster (carnival):** four stations joined by an elevated loop. The car waits 4 s at each station and holds 4 survivors. Press E at a station to get on and at the next stop to get off. The hunter can't hit riders, and riders can heal each other.
- **Abandoned train (train yard):** four empty walk-in carriages parked across the middle of the map, with a double door at each end and two windows a side; one carriage has a radio inside. Walk in and its roof fades away so you can see inside. The doors and windows stay open for 60 s at the start, then 50 to 70 s each time. Red lamps over the doors flash for 5 s, then every door and window on the train locks for 15 s: nobody, survivor or hunter, gets in or out, and nobody can see or hit through the shut windows. Anyone standing in a doorway is pushed out of it.
- **Hatch:** when only one survivor is left, a hatch opens on the map and they can escape through it.
- Windows can be vaulted. Pallets can be dropped on the hunter to stun them; the hunter breaks dropped pallets.
- Bushes, hay and snowbanks hide survivors from a hunter further than about 2.5 tiles away.

### Characters

Hunters:
- **Clockmaker:** *Set clock* (Q, 8 s recharge) places up to 3 clocks. *Wind back* (F, 50 s) teleports to the clock nearest the mouse; survivors near it hear a chime.
- **Professor:** *Pop quiz* (Q, 60 s) reveals every survivor on the map for 2 s, and radios being repaired within 15 steps take 1.5× as long for whatever is left.

Survivors:
- **Doctor:** heals others twice as fast. *Self-heal* (Q, once per game): heal yourself, or get back up when knocked down.
- **Toymaker:** *Wind-up robot* (Q, 80 s) decodes a radio at half speed for 25 s. The hunter can smash it.
- **Magician:** *Vanish* (Q, 3 times per game, 20 s recharge) makes them invisible to the hunter for 3 s, with no footprints. A swing in the right place still hits.
- **Balloon Seller:** rescues in 1 s. *Ballast* (Q, 80 s) ties a sandbag to the nearest cage, empty or not; the next survivor locked in it rises at half speed for 15 s from that moment.

### Maps

Both maps are 112 × 80 tiles (5× the area of the first versions): four districts joined by a cross of wide avenues, with the hunter starting in the middle. There are 11 radios, 8 cages spread as far apart as possible, and 2 exit gates far apart.

- **Abandoned Carnival:** a carousel, a working ferris wheel, a big top circus tent and a haunted house (one per district), plus striped tents, booths, a fun house, hay bales and a lamp-lit midway.
- **Snowy Train Yard:** an abandoned walk-in passenger train across the middle, rows of parked trains with two steam locomotives, a station, a brick engine shed, a signal tower, water towers and crate stacks, with falling snow.

The maps are generated by `tools/make-maps.py` (edit it, run `python3 tools/make-maps.py`, then `npm test`).

## Running it yourself

```bash
cd game
npm install
npm run dev        # http://localhost:5173
```

`npm run build` writes the static site to `game/dist`. Any static host works, since there is no server.

### Free hosting on GitHub Pages

The repository's Pages workflow (`.github/workflows/deploy.yml`) builds this game too and publishes it at **`https://<user>.github.io/<repo>/game/`**, next to the notes app. Pages must be enabled (Settings → Pages → Source: GitHub Actions), and the workflow runs on pushes to `main`.

## Better-looking characters (model files)

The built-in figures are made of simple shapes. Any character can be replaced by a `.glb` model file: see [public/models/README.md](public/models/README.md), which also explains how to make one with free AI tools. Characters without a file keep the built-in figure.

## Tests

```bash
npm test               # rules, maps, bots and network snapshot tests (vitest)
npx tsc --noEmit       # type check
npm run build && npx vite preview --port 4180
node tests/e2e/practice.cjs                    # practice game on the carnival map
MAP=train-yard node tests/e2e/practice.cjs     # the same on the train yard
node tests/e2e/hunter-wake.cjs                 # black wake-up screen, then gone
node tests/e2e/showcase.cjs                    # character line-up screenshot (?showcase=still)
npm run peer-server &                          # local PeerJS broker on 127.0.0.1:9000
node tests/e2e/multiplayer.cjs                 # 3 browsers: host + 2 clients over WebRTC
node tests/e2e/five-players.cjs                 # full room of 5 on the train yard, a sixth is turned away, the train lock reaches clients
node tests/e2e/landmarks.cjs                   # screenshots of every landmark on both maps
node tests/e2e/coaster.cjs                     # ride the roller coaster and get off at the next station
node tests/e2e/train.cjs                       # walk into the train, roof cut-away, red lights, lockdown, open again
node tests/e2e/custom-model.cjs                # needs a test model, see the comment at its top
```

Screenshots go to `tests/e2e/shots/` (ignored by git).

## How it works

- `src/sim.ts` holds all the rules. The host runs it at 60 ticks per second in a Web Worker timer (so it keeps running in a background tab) and sends snapshots to the others 20 times per second.
- Clients move their own character straight away and send their position; the host checks speed and walls and corrects clients that drift. Other players are drawn 100 ms behind with interpolation.
- `src/net.ts` uses PeerJS. Room code = peer id `lastsignal-v1-<code>`. A player who leaves is replaced by a bot; if the host leaves, the others are told.
- `src/bots.ts` drives bots with path finding and distance fields.
- `src/render3d.ts`, `src/scenery.ts` and `src/models.ts` draw the scene with three.js; `src/customModels.ts` loads model files.
- `src/maps/*.ts` are ASCII maps; the legend is in `src/map.ts`.

## Known limits

- Some strict networks (certain office or school networks) block peer-to-peer connections. There is no relay (TURN) server, because the free ones are unreliable.
- Bots are decent but not clever. Bot survivors heal wounded teammates nearby and stand still while being healed, jump on the roller coaster when chased, avoid the train doors while its red lights flash, and the Magician vanishes when the hunter gets close. A bot hunter's speed depends on the number of survivors (80%, 85%, 98% and 110% of normal for 1 to 4), tuned so bot survivors win about 60% of bot-only games.
- The bigger maps draw more objects: about 260 draw calls a frame on the carnival and 600 on the train yard (was 120 and 220). Fine on recent Macs; if an older one stutters, the train cars are the first thing to merge.
