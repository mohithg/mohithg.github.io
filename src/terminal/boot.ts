/**
 * The boot sequence.
 *
 * A faithful OpenSSH first-connection handshake, then the banner. It is theatre,
 * but it is accurate theatre: the fingerprint format, the warning wording and
 * the "Last login" line are all what the real client prints. That accuracy is
 * the whole joke, so keep it exact if you edit this.
 */

import type { Theme } from './types';
import { paint, dim, bold } from './ansi';

export type BootStep = {
  text: string;
  /** Typed character by character when true, printed whole when false. */
  typed: boolean;
  /** Milliseconds to wait after this step lands. */
  pause: number;
  /** Milliseconds per character while typing. */
  speed?: number;
};

/** Stable, and deliberately not a real key. It is a prop. */
const FINGERPRINT = 'SHA256:kQ8vN2rTxL9pWc4mZbF7yJdH3sAeR6uGkX1oViQn0Tw';

function stamp(now: Date): string {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const p = (n: number) => String(n).padStart(2, '0');
  return (
    `${days[now.getDay()]} ${months[now.getMonth()]} ${p(now.getDate())} ` +
    `${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())} ${now.getFullYear()}`
  );
}

export type BootOptions = {
  theme: Theme;
  now: Date;
  /** Shown on the "Last login" line. Never a real address. */
  from?: string;
  /** First-time visitors see the host-key prompt; returning ones do not. */
  firstVisit: boolean;
};

export function bootScript(opts: BootOptions): BootStep[] {
  const { theme } = opts;
  const host = 'mohithg.com';
  const ip = '104.21.17.236';

  const steps: BootStep[] = [
    { text: `${paint(theme.accent2, '$')} ssh ${host}`, typed: true, pause: 340, speed: 42 },
  ];

  if (opts.firstVisit) {
    steps.push(
      {
        text: dim(`The authenticity of host '${host} (${ip})' can't be established.`),
        typed: false,
        pause: 160,
      },
      { text: dim(`ED25519 key fingerprint is ${FINGERPRINT}.`), typed: false, pause: 160 },
      {
        text: dim('This key is not known by any other names.'),
        typed: false,
        pause: 220,
      },
      {
        text: `Are you sure you want to continue connecting (yes/no/[fingerprint])? ${bold('yes')}`,
        typed: false,
        pause: 420,
      },
      {
        text: dim(`Warning: Permanently added '${host}' (ED25519) to the list of known hosts.`),
        typed: false,
        pause: 260,
      },
    );
  }

  steps.push(
    { text: '', typed: false, pause: 90 },
    {
      text: dim(`Last login: ${stamp(opts.now)}${opts.from ? ` from ${opts.from}` : ''}`),
      typed: false,
      pause: 260,
    },
    { text: '', typed: false, pause: 120 },
  );

  return steps;
}

/** Shown after `exit`, matching what a real session prints on disconnect. */
export function farewell(theme: Theme): string[] {
  return [
    '',
    dim('Connection to mohithg.com closed.'),
    '',
    `${paint(theme.muted, 'press')} ${paint(theme.accent, 'R')} ${paint(theme.muted, 'to reconnect, or')} ${paint(theme.accent, 'ESC')} ${paint(theme.muted, 'to go back to the site')}`,
  ];
}
