'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { ChatHistory, pasteable } = require('../src/chatcopy');

test('lists the latest players messages for the chat tab', () => {
  const c = new ChatHistory();
  const fed = [
    '10:00:00,000 - [Groupe] Yami : on y va',
    '10:00:01,000 - [Information (combat)] Yami: -300 PV (Feu)',
    '10:00:02,000 - [Information (jeu)] Kun : a ramassé 3 x Plume',
    '10:00:03,000 - [Guilde] Kun : notre discord :',
    'https://example.org/invite',
    "10:00:04,000 - [Information (jeu)] Vous avez gagné 120 points d'expérience.",
    'suite d une ligne du jeu',
  ].map((l) => c.feed(l));
  // only the players' lines (and a continuation of one) are worth an update
  assert.deepStrictEqual(fed, [true, false, false, true, true, false, false]);
  const list = c.recent(10);
  assert.deepStrictEqual(
    list.map(({ time, channel, author, text }) => [time, channel, author, text]),
    [
      ['10:00', 'Groupe', 'Yami', 'on y va'],
      ['10:00', 'Guilde', 'Kun', 'notre discord : https://example.org/invite'],
    ]
  );
  assert.ok(list[1].id > list[0].id);
  assert.strictEqual(c.recent(1).length, 2); // one per channel
});

test('a busy channel does not push the other channels out', () => {
  const c = new ChatHistory();
  c.feed('10:00:00,000 - [Commerce] Kun : vends plumes');
  for (let i = 0; i < 300; i++) c.feed(`10:00:01,000 - [Guilde] Yami : message ${i}`);
  const list = c.recent(40);
  assert.strictEqual(list.filter((m) => m.channel === 'Guilde').length, 40);
  assert.deepStrictEqual(list.filter((m) => m.channel === 'Commerce').map((m) => m.text), ['vends plumes']);
  assert.strictEqual(list.at(-1).text, 'message 299');
});

test('fight lines do not push the players messages out', () => {
  const c = new ChatHistory();
  c.feed('10:00:00,000 - [Groupe] Yami : on attaque le boss ?');
  for (let i = 0; i < 2000; i++) c.feed(`10:00:01,000 - [Information (combat)] Kun: -${i} PV (Feu)`);
  assert.deepStrictEqual(c.recent(5).map((m) => m.text), ['on attaque le boss ?']);
});

test('the copied text is on one line: the game chat input breaks on a line break', () => {
  assert.strictEqual(pasteable('Notre discord :\nhttps://example.org/invite'), 'Notre discord : https://example.org/invite');
  assert.strictEqual(pasteable('a\r\n\n  b\tc\u0007'), 'a bc');
});
