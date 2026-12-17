// Character roster. Abilities are implemented in sim.ts (search for the ability id).

export type Role = 'hunter' | 'survivor';

export interface AbilityDef {
  id: string;
  key: 'Q' | 'F';
  name: string;
  desc: string;
  cd: number;          // cooldown in seconds after use
  charges?: number;    // uses per game (unlimited when missing)
}

export interface CharDef {
  id: string;
  role: Role;
  name: string;
  color: string;
  accent: string;
  blurb: string;
  abilities: AbilityDef[];
  decodeMul?: number;
  healOthersMul?: number;
  rescueMul?: number;
}

export const CHARACTERS: CharDef[] = [
  {
    id: 'clockmaker', role: 'hunter', name: 'Clockmaker', color: '#5b2a3c', accent: '#e8b04a',
    blurb: 'Sets ticking clocks around the map and steps through time to reach them.',
    abilities: [
      { id: 'placeClock', key: 'Q', name: 'Set clock', desc: 'Place a clock where you stand (up to 3).', cd: 8 },
      { id: 'windBack', key: 'F', name: 'Wind back', desc: 'Teleport to the clock nearest your mouse. Survivors near it hear it chime.', cd: 50 },
    ],
  },
  {
    id: 'professor', role: 'hunter', name: 'Professor', color: '#2f3b4c', accent: '#e9e2c8',
    blurb: 'Springs a pop quiz: every survivor is exposed and nearby radios get much harder.',
    abilities: [
      { id: 'popQuiz', key: 'Q', name: 'Pop quiz', desc: 'Every survivor is revealed for 2s, and radios being repaired within 15 steps take 1.5x as long for whatever is left.', cd: 60 },
    ],
  },
  {
    id: 'doctor', role: 'survivor', name: 'Doctor', color: '#e9eef2', accent: '#d9534f',
    blurb: 'Heals teammates twice as fast and can patch themself up once.',
    healOthersMul: 2,
    abilities: [
      { id: 'selfHeal', key: 'Q', name: 'Self-heal', desc: 'Once per game: heal yourself (3s), or get back up when knocked down (6s).', cd: 0, charges: 1 },
    ],
  },
  {
    id: 'toymaker', role: 'survivor', name: 'Toymaker', color: '#f0c05a', accent: '#3d7cc9',
    blurb: 'Winds up a little robot that keeps decoding a radio while they run.',
    abilities: [
      { id: 'robot', key: 'Q', name: 'Wind-up robot', desc: 'Next to a radio: leave a robot that decodes it at half speed for 25s. The hunter can smash it.', cd: 80 },
    ],
  },
  {
    id: 'magician', role: 'survivor', name: 'Magician', color: '#3a2d5c', accent: '#d4af37',
    blurb: 'A stage magician who can vanish into thin air, three times a night.',
    abilities: [
      { id: 'vanish', key: 'Q', name: 'Vanish', desc: 'Turn invisible to the hunter for 3s (no footprints either). The hunter can still hit you by swinging where you are.', cd: 20, charges: 3 },
    ],
  },
  {
    id: 'balloon', role: 'survivor', name: 'Balloon Seller', color: '#8fd3ff', accent: '#ff6fae',
    blurb: 'Knows balloons inside out: frees caged teammates in 1s instead of 3s.',
    rescueMul: 3,
    abilities: [
      { id: 'ballast', key: 'Q', name: 'Ballast', desc: 'Tie a sandbag to the nearest cage, empty or not. The next teammate locked in it rises at half speed for 15s.', cd: 80 },
    ],
  },
];

export const charById = (id: string): CharDef => CHARACTERS.find(c => c.id === id) ?? CHARACTERS[0];
export const charsFor = (role: Role) => CHARACTERS.filter(c => c.role === role);
