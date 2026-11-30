'use strict';

// Colours of the chat channels, as the player sees them in the game: taken
// from the interface theme they selected (themes/config.properties, next to
// the logs folder), else the game's default colours.

const fs = require('fs');
const path = require('path');

// Channel name in the log -> colour id in the theme (Recrutement (FR) -> frRecruitment...).
function colorId(channel) {
  const fixed = {
    Groupe: 'party',
    Guilde: 'guild',
    Commerce: 'trade',
    Privé: 'private',
    Proximité: 'vicinity',
    Politique: 'politic',
    'Champ de bataille': 'battleground',
    'Discussion Ankama': 'intergame',
  }[channel];
  if (fixed) return fixed;
  const m = /^(Communauté|Recrutement) \((FR|EN|ES|PT)\)$/.exec(channel);
  return m ? `${m[2].toLowerCase()}${m[1] === 'Communauté' ? 'Community' : 'Recruitment'}` : null;
}

// The game's default theme.
const DEFAULTS = {
  party: '#00e4ff',
  guild: '#975fff',
  trade: '#b3783e',
  private: '#7ec3ff',
  vicinity: '#ffffff',
  politic: '#f0cc0a',
  battleground: '#f16392',
  intergame: '#f09300',
  frCommunity: '#9ec79d',
  enCommunity: '#9ec79d',
  esCommunity: '#9ec79d',
  ptCommunity: '#9ec79d',
  frRecruitment: '#e4a0d5',
  enRecruitment: '#e4a0d5',
  esRecruitment: '#e4a0d5',
  ptRecruitment: '#e4a0d5',
};

// "#00e4ff" or "0.94,0.80,0.04,1.0" (red, green, blue, alpha from 0 to 1) -> "#rrggbb".
function toHex(value) {
  if (/^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase();
  const parts = value.split(',').map(Number);
  if (parts.length < 3 || parts.slice(0, 3).some((v) => !(v >= 0 && v <= 1))) return null;
  return `#${parts.slice(0, 3).map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
}

// The <color id="partyChannelColor" color="..."/> entries of a theme's colors.xml.
function parseColors(xml) {
  const colors = {};
  for (const [, id, value] of xml.matchAll(/<color id="(\w+)ChannelColor" color="([^"]+)"/g)) {
    const hex = toHex(value.trim());
    if (hex) colors[id] = hex;
  }
  return colors;
}

// channel colour ids -> "#rrggbb", for the logs folder of the game.
function readChatColors(logsDir) {
  const themes = path.join(logsDir, '..', 'themes');
  try {
    const selected = /^selectedTheme=(.+)$/m.exec(fs.readFileSync(path.join(themes, 'config.properties'), 'utf8'));
    const xml = fs.readFileSync(path.join(themes, path.basename(selected[1].trim()), 'theme', 'colors', 'colors.xml'), 'utf8');
    return { ...DEFAULTS, ...parseColors(xml) };
  } catch {
    return { ...DEFAULTS }; // default theme, or no theme folder
  }
}

module.exports = { colorId, parseColors, readChatColors };
