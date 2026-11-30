'use strict';

// The game's chat can't be copied from: its players' messages are taken from
// the chat log and listed in the overlay's chat tab, where a click copies one.

const STAMP = /^(\d{2}:\d{2}):\d{2},\d+ - \[([^\]]+)\] (.*)$/;
const KEEP = 200; // players' messages remembered
// Said by a player (the game's own lines can also read "Name : ...").
const isPlayers = (msg) => !!msg.author && !/^(Information|Messages)/.test(msg.channel);

class ChatHistory {
  constructor() {
    this.messages = []; // players' { id, time, channel, author, text }, oldest first
    this.last = null; // the last line's message, which a line without timestamp continues
    this.count = 0;
  }

  // True when a player's message was added (or continued).
  feed(line) {
    line = line.trimEnd();
    const m = STAMP.exec(line);
    if (!m) {
      if (!this.last || !line) return false;
      this.last.text += `\n${line}`; // a multi-line message
      return isPlayers(this.last);
    }
    const [, time, channel, rest] = m;
    const said = /^(.+?) : ([\s\S]*)$/.exec(rest);
    const id = ++this.count;
    this.last = said ? { id, time, channel, author: said[1], text: said[2] } : { id, time, channel, author: null, text: rest };
    if (!isPlayers(this.last)) return false;
    this.messages.push(this.last);
    if (this.messages.length > KEEP) this.messages.splice(0, this.messages.length - KEEP);
    return true;
  }

  // The last n players' messages, oldest first, each on one line.
  recent(n) {
    return this.messages.slice(-n).map(({ id, time, channel, author, text }) => ({ id, time, channel, author, text: pasteable(text) }));
  }
}

// The text to copy: on one line, as the game's chat input breaks on a pasted
// line break.
function pasteable(text) {
  return text.replace(/\s*[\r\n]+\s*/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '').trim();
}

module.exports = { ChatHistory, pasteable };
