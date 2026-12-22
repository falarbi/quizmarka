// The optional class list: who may take a quiz.
import { norm } from './mark.js';

export const MAX_CLASS = 1000;
export const normalizeIndex = (v) => String(v ?? '').replace(/\s+/g, '').toUpperCase().slice(0, 30);

const hasDigit = (s) => /\d/.test(s);

// One student per line: index number and name in either order, split by a comma, tab or semicolon
// (pasting two columns from Excel gives tabs). A leading serial number column is ignored.
// Returns { roster: { INDEX: name } | null, count } or { error }.
export function parseRoster(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const roster = new Map();
  let first = true;
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n].trim();
    if (!line) continue;
    let parts = line.split(/[,;\t]/).map((p) => p.replace(/^"|"$/g, '').trim()).filter(Boolean);
    if (parts.length === 1) {
      const words = parts[0].split(/\s+/);
      const at = words.findIndex(hasDigit);
      if (at >= 0) parts = [words[at], words.filter((_, i) => i !== at).join(' ')].filter(Boolean);
    }
    const numbered = parts.filter(hasDigit).sort((a, b) => b.length - a.length);
    const index = normalizeIndex(numbered[0]);
    const name = parts.filter((p) => !hasDigit(p)).join(' ').slice(0, 80);
    const header = first && !numbered.length; // e.g. "Name, Index number"
    first = false;
    if (header) continue;
    if (!index || !name) return { error: `Class list line ${n + 1} needs both a name and an index number.` };
    if (roster.has(index)) return { error: `Class list line ${n + 1} repeats index number ${index}.` };
    roster.set(index, name);
    if (roster.size > MAX_CLASS) return { error: `A class list can have at most ${MAX_CLASS} students.` };
  }
  return { roster: roster.size ? Object.fromEntries(roster) : null, count: roster.size };
}

// Lenient on purpose: one shared name of 2+ letters is enough, so spelling order and middle names do not lock anyone out.
export function nameMatches(typed, listed) {
  const words = (s) => norm(s).split(' ').filter((w) => w.length > 1);
  const known = new Set(words(listed));
  return !known.size || words(typed).some((w) => known.has(w));
}
