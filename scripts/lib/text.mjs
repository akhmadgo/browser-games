// Makes text from strangers safe to print in logs and in GitHub comments.

/** For logs: one line, no control characters, and nothing the Actions runner could read as a command. */
export function plain(value) {
  return String(value).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').replace(/:(?=:)/g, ': ').replace(/##\[/g, '## [').trim();
}

/** At most `max` characters, so a stranger cannot fill a report. */
export function short(value, max = 200) {
  const letters = [...String(value).slice(0, max * 2 + 2)];
  return letters.length > max ? `${letters.slice(0, max - 3).join('')}...` : letters.join('');
}

/** GitHub refuses comments above 65,536 characters. Cuts at the end of a line. */
export function capped(value, max = 60_000) {
  const text = String(value);
  if (text.length <= max) return text;
  const note = '\n\nThe rest was left out because it is too long.\n';
  const head = text.slice(0, max - note.length);
  return head.slice(0, Math.max(head.lastIndexOf('\n'), 0)) + note;
}

/** For Markdown: shows as the same text, but cannot ping people, link, draw images or add HTML. */
export function md(value) {
  return plain(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\\`*_{}[\]()#+!|~$-]/g, '\\$&')
    .replace(/@/g, '@\u200b')
    .replace(/gh\\-(?=\d)/gi, (m) => `${m}\u200b`)
    .replace(/#/g, '#\u200b')
    .replace(/:\/\//g, ':\u200b//')
    .replace(/www\./gi, (m) => `${m.slice(0, 3)}\u200b.`);
}

/** A fenced block that its content cannot close. GitHub does not link, ping or render anything inside. */
export function fence(value, language = '') {
  const text = String(value).trimEnd();
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const ticks = '`'.repeat(Math.max(3, longest + 1));
  return `${ticks}${language}\n${text}\n${ticks}`;
}
