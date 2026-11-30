'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { colorId, parseColors, readChatColors } = require('../src/chatcolors');

test('maps the log channels to the theme colour ids', () => {
  assert.strictEqual(colorId('Groupe'), 'party');
  assert.strictEqual(colorId('Recrutement (FR)'), 'frRecruitment');
  assert.strictEqual(colorId('Communauté (EN)'), 'enCommunity');
  assert.strictEqual(colorId('Information (jeu)'), null);
});

test('reads hex and 0-1 colours of a theme', () => {
  const xml = `<colors>
    <color id="partyChannelColor" color="#00E4FF"/> <!-- Groupe -->
    <color id="politicChannelColor" color="0.94,0.80,0.04,1.0"/>
    <color id="selectedCellColor" color="#243046"/>
    <color id="guildChannelColor" color="nonsense"/>
  </colors>`;
  assert.deepStrictEqual(parseColors(xml), { party: '#00e4ff', politic: '#f0cc0a' });
});

test('uses the selected theme, else the default colours', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'waktools-'));
  const logs = path.join(root, 'logs');
  fs.mkdirSync(logs);
  assert.strictEqual(readChatColors(logs).guild, '#975fff'); // no theme folder

  const dir = path.join(root, 'themes', 'theme_Test', 'theme', 'colors');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(root, 'themes', 'config.properties'), '#date\nselectedTheme=theme_Test\n');
  fs.writeFileSync(path.join(dir, 'colors.xml'), '<color id="guildChannelColor" color="#123456"/>');
  const colors = readChatColors(logs);
  assert.strictEqual(colors.guild, '#123456');
  assert.strictEqual(colors.party, '#00e4ff'); // not in the theme: default
  fs.rmSync(root, { recursive: true, force: true });
});
