/**
 * Input normalisation.
 *
 * xterm.js and a raw-mode TTY both hand us the same thing: a string of bytes
 * that may contain several keypresses at once. This turns that into a list of
 * structured keys so the engine never has to know about escape sequences.
 */

export type Key = {
  /**
   * 'char' carries a printable in `ch`. Everything else is a named key.
   */
  name:
    | 'char'
    | 'up'
    | 'down'
    | 'left'
    | 'right'
    | 'enter'
    | 'tab'
    | 'backtab'
    | 'esc'
    | 'backspace'
    | 'delete'
    | 'home'
    | 'end'
    | 'pageup'
    | 'pagedown'
    | 'unknown';
  ch?: string;
  ctrl?: boolean;
  alt?: boolean;
};

/** CSI final byte to key name, for the sequences a terminal actually sends. */
const CSI_KEYS: Record<string, Key['name']> = {
  A: 'up',
  B: 'down',
  C: 'right',
  D: 'left',
  H: 'home',
  F: 'end',
  Z: 'backtab',
};

const TILDE_KEYS: Record<string, Key['name']> = {
  '1': 'home',
  '3': 'delete',
  '4': 'end',
  '5': 'pageup',
  '6': 'pagedown',
  '7': 'home',
  '8': 'end',
};

export function parseKeys(data: string): Key[] {
  const keys: Key[] = [];
  let i = 0;

  while (i < data.length) {
    const c = data[i];

    // Escape sequences.
    if (c === '\x1b') {
      const rest = data.slice(i);

      // CSI: ESC [ ... final, and the SS3 variant ESC O A used in application
      // cursor mode, which xterm.js turns on by default.
      const csi = /^\x1b(?:\[|O)([0-9;]*)([A-Za-z~])/.exec(rest);
      if (csi) {
        const [seq, params, final] = csi;
        if (final === '~') {
          const base = params.split(';')[0];
          keys.push({ name: TILDE_KEYS[base] ?? 'unknown' });
        } else {
          const name = CSI_KEYS[final] ?? 'unknown';
          // Modifier is the second parameter: 5 and 6 mean ctrl is held.
          const mod = Number(params.split(';')[1] ?? '1');
          keys.push({ name, ctrl: mod === 5 || mod === 6 });
        }
        i += seq.length;
        continue;
      }

      // Alt+key arrives as ESC followed by the character.
      if (i + 1 < data.length && data[i + 1] >= ' ' && data[i + 1] !== '\x7f') {
        keys.push({ name: 'char', ch: data[i + 1], alt: true });
        i += 2;
        continue;
      }

      keys.push({ name: 'esc' });
      i += 1;
      continue;
    }

    if (c === '\r' || c === '\n') {
      keys.push({ name: 'enter' });
      i += 1;
      continue;
    }
    if (c === '\t') {
      keys.push({ name: 'tab' });
      i += 1;
      continue;
    }
    if (c === '\x7f' || c === '\b') {
      keys.push({ name: 'backspace' });
      i += 1;
      continue;
    }

    // Control characters: map back to the letter that produced them.
    const code = c.charCodeAt(0);
    if (code < 0x20) {
      keys.push({ name: 'char', ch: String.fromCharCode(code + 96), ctrl: true });
      i += 1;
      continue;
    }

    // Printable, taken by codepoint so astral characters survive intact.
    const ch = String.fromCodePoint(data.codePointAt(i) as number);
    keys.push({ name: 'char', ch });
    i += ch.length;
  }

  return keys;
}

/**
 * A stateful wrapper for transports that can split a chunk mid-sequence.
 *
 * A TTY read boundary can land between the ESC and the rest of an arrow key,
 * which parseKeys alone would type out as a literal "[A". This holds back a
 * trailing fragment that is unambiguously an incomplete CSI or SS3 sequence.
 *
 * It deliberately never holds a lone trailing ESC: that is how the Escape key
 * itself arrives, and waiting for a byte that may never come would make Escape
 * feel broken. That leaves one rare split (ESC alone, then "[A" separately)
 * still mis-parsed, which is the same trade a timeout-free parser always makes.
 */
export function createKeyStream(): (data: string) => Key[] {
  let pending = '';
  return (data: string): Key[] => {
    const buf = pending + data;
    pending = '';

    // Look for an incomplete sequence at the very end of the buffer.
    const tail = /\x1b(?:\[|O)[0-9;?]*$/.exec(buf);
    if (tail && tail.index + tail[0].length === buf.length) {
      pending = tail[0];
      return parseKeys(buf.slice(0, tail.index));
    }
    return parseKeys(buf);
  };
}

/** True for keys that should wake the screensaver or cancel a running effect. */
export function isWakeKey(key: Key): boolean {
  return key.name !== 'unknown';
}
