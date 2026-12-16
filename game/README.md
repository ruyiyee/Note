# Last Signal

An original 3D top-down browser game of hide and chase: one **hunter** against one to three **survivors**, on gothic night maps.
The survivors repair old radios to power the exit gates. The hunter catches them and ties them to balloon cages.

- Free to play and to host: no accounts, no servers to pay for. Multiplayer is peer to peer (WebRTC), with the free PeerJS broker used only to find each other by room code.
- 2 to 4 players, or practice alone against bots. Empty seats can be filled with bots.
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
- Radios needed: number of survivors + 2 (2 when there is only one survivor). When they are done, the **exit gates** get power. Opening a gate takes 18 seconds, then survivors escape through the exit.
- A hit **wounds** a survivor; a second hit **knocks them down**. The hunter carries them to a **balloon cage**.
- Cage: **90 seconds** before it flies away the first time, **40 seconds** the second time, and the **third time is immediate**.
- **Rescue** from a cage takes **6 seconds** (the Balloon Seller takes 3). Healing a wounded teammate takes 10 seconds, a downed one 12.
- **Hatch:** when only one survivor is left, a hatch opens on the map and they can escape through it.
- Windows can be vaulted. Pallets can be dropped on the hunter to stun them; the hunter breaks dropped pallets.
- Bushes, hay and snowbanks hide survivors from a hunter further than about 2.5 tiles away.

### Characters

Hunters:
- **Clockmaker:** *Set clock* (Q, 8 s recharge) places up to 3 clocks. *Wind back* (F, 50 s) teleports to the clock nearest the mouse; survivors near it hear a chime.
- **Professor:** *Pop quiz* (Q, 60 s) reveals survivors within 15 steps for 1.5 s, and radios they are repairing take 1.5× as long for whatever is left.

Survivors:
- **Doctor:** heals others twice as fast. *Self-heal* (Q, once per game): heal yourself, or get back up when knocked down.
- **Toymaker:** *Wind-up robot* (Q, 80 s) decodes a radio at half speed for 25 s. The hunter can smash it.
- **Chameleon Actress:** *Disguise* (Q, 60 s) turns into a barrel while standing still, for up to 12 s.
- **Balloon Seller:** rescues twice as fast (3 s). *Ballast* (Q, 80 s) makes a caged teammate's cage rise at half speed for 15 s.

### Maps

- **Abandoned Carnival:** tents, a carousel, a ferris wheel, lamp posts and hay bales, at night.
- **Snowy Train Yard:** rows of parked trains, a station, crates and water towers, with falling snow.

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
- Bots are decent but not clever. With three bot survivors against a bot hunter, the survivors win about 40% of games.
