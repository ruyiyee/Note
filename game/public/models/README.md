# Character models

Put a 3D model here to replace a character's built-in figure:

1. Export the model as **glTF binary** (`.glb`), named after the character id:
   `clockmaker.glb`, `professor.glb`, `doctor.glb`, `toymaker.glb`, `magician.glb`, `balloon.glb`.
2. Add the id to `models.json`, for example `["clockmaker", "doctor"]`.
3. Optional animations inside the file are picked up by name:
   a clip whose name contains `idle`, one with `walk` or `run`, and one with `attack`, `slash` or `punch`.

The model should face forward along +Z (the glTF default) and stand on the ground at y = 0.
The game scales it to the right height (survivors about 52 units, hunters about 70).
Characters without a file keep the built-in figure.

## Making realistic gothic characters with free tools

These steps run in the browser on any computer. They are a recipe, not something the game does for you.

1. **Concept picture.** Make one front-view picture per character with a free image generator. Ask for: *full body, front view, standing in a T-pose, plain grey background, about 3 heads tall (big head, short body), gothic Victorian outfit, realistic materials, dark and moody*, plus the character's look (for example *Doctor: white coat stained red, leather bag, round glasses*). Use your own descriptions; don't name or upload characters from other games.
2. **Picture → 3D model.** Upload the picture to one of these:
   - **TRELLIS.2** by Microsoft (free demo on Hugging Face, MIT licence, no account; a daily limit on use). Download the `.glb`.
   - **Meshy** free plan (account needed): 100 credits and 10 downloads a month, Meshy 6 Lite only. Free models are CC BY 4.0, so credit Meshy in the game's README.
3. **Skeleton and animations.** The game plays clips named idle, run/walk and attack. Use Meshy's auto-rigging if your plan offers it, or **Mixamo** (free with an Adobe account): upload, place the markers, then download *Idle*, *Running* and an attack animation. Big heads can confuse the auto-rigger; check the result before exporting.
4. **Combine and export.** In **Blender** (free), import the rigged model and its animations, name the clips `idle`, `run` and `attack`, and export as glTF binary (`.glb`). Keep each file under about 10 MB so the game loads fast.
5. Put the file here, add its id to `models.json`, and run `npm run dev` to look at it in the game.

Check the licence of anything you download before putting it in the game, and list the credits in `game/README.md`.
