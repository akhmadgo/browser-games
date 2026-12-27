import { FIELDS } from '../scripts/lib/submission.mjs';

export const SITE = { siteUrl: 'https://akhmadgo.github.io/browser-games/', trustedSameOrigin: ['fast-racing'] };

export const listing = (changes = {}) => ({
  title: 'Moon Hopper',
  tagline: 'Jump between moons before the light runs out',
  description: 'Hop from one small moon to the next.\n\nEvery jump uses light, and light comes from the sun side.',
  url: 'https://games.example.com/moon-hopper/',
  author: { name: 'Sam', github: 'sam-dev' },
  kind: 'game',
  tags: ['platformer', 'space'],
  controls: ['keyboard'],
  players: 'solo',
  phone: false,
  embed: true,
  permissions: [],
  coverAlt: 'A small robot in the air between two moons',
  added: '2026-01-10',
  status: 'live',
  ...changes,
});

export const without = (key) => {
  const game = listing();
  delete game[key];
  return game;
};

export const answers = {
  'game-title': 'Moon Hopper',
  tagline: 'Jump between moons before the light runs out',
  description: 'Hop from one small moon to the next.\r\n\r\n\r\nEvery jump uses  light, and light comes from the sun side.',
  url: 'https://game.com/moon/',
  source: '_No response_',
  author: 'Sam',
  kind: 'Game',
  tags: 'Platformer, 3D',
  controls: 'keyboard, gamepad',
  players: 'Solo',
  phone: 'No',
  embed: 'Yes',
  permissions: 'none',
  cover: '![shot](https://github.com/user-attachments/assets/0a1b)',
  'cover-alt': 'A small robot in the air between two moons',
  confirm: '- [x] I made this game or have the rights to publish it.\n- [X] The game follows the content rules.',
};

/** The body of a submission issue, as GitHub writes it. */
export const form = (changes = {}) => FIELDS.map(([id, label]) => `### ${label}\n\n${{ ...answers, ...changes }[id]}`).join('\n\n');
