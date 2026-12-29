// A terminal's content as text for a narrow screen (the phone, mobile.js). A headless terminal
// follows the pty's output; its lines are joined again where they were only broken for its width.
const { Terminal } = require('@xterm/headless');

const SCROLLBACK = 2000;
const MAX_LINES = 600;

/** Follows one pty. rev changes with every output, so a reader can tell whether there is news. */
function createMirror(cols, rows) {
  const term = new Terminal({ cols, rows, scrollback: SCROLLBACK, allowProposedApi: true });
  let rev = 1;
  return {
    write(data) { rev++; term.write(data); },
    resize(c, r) { rev++; term.resize(c, r); },
    dispose() { term.dispose(); },
    get rev() { return rev; },
    get bracketedPaste() { return term.modes.bracketedPasteMode; },
    get appCursor() { return term.modes.applicationCursorKeysMode; },
    /** {rev, text, spans}, once everything written so far has been processed. */
    read() {
      return new Promise(resolve => term.write('', () => {
        const buf = term.buffer.active, lines = [];
        for (let i = 0; i < buf.length; i++) {
          const line = buf.getLine(i), { t, s } = styled(line);
          // A line the terminal wrapped itself belongs to the one before, spaces at the break included.
          const last = lines[lines.length - 1];
          if (line.isWrapped && last) { last.t += t; last.s.push(...s); }
          else lines.push({ t, s });
        }
        resolve({ rev, ...spansOf(layout(lines, term.cols)) });
      }));
    },
  };
}

// A terminal line as its text and, for each character of it, its look ('' = default).
function styled(line) {
  let t = '';
  const s = [];
  for (let x = 0; x < line.length; x++) {
    const cell = line.getCell(x);
    if (!cell || !cell.getWidth()) continue; // the second half of a wide character
    const chars = cell.getChars() || ' ';
    const look = lookOf(cell);
    t += chars;
    for (let i = 0; i < chars.length; i++) s.push(look);
  }
  return { t, s };
}

// "fg,bg,flags": a colour is a palette number, #rrggbb or empty; flags: 1 bold, 2 dim, 4 italic,
// 8 underline, 16 inverse.
function lookOf(cell) {
  const hex = n => '#' + n.toString(16).padStart(6, '0');
  const fg = cell.isFgDefault() ? '' : cell.isFgRGB() ? hex(cell.getFgColor()) : cell.getFgColor();
  const bg = cell.isBgDefault() ? '' : cell.isBgRGB() ? hex(cell.getBgColor()) : cell.getBgColor();
  const flags = (cell.isBold() ? 1 : 0) | (cell.isDim() ? 2 : 0) | (cell.isItalic() ? 4 : 0) | (cell.isUnderline() ? 8 : 0) | (cell.isInverse() ? 16 : 0);
  return fg === '' && bg === '' && !flags ? '' : `${fg},${bg},${flags}`;
}

// The lines as one text, and where it looks different: spans [start, end, fg, bg, flags].
function spansOf(lines) {
  const spans = [];
  let at = 0;
  for (const { t, s } of lines) {
    for (let i = 0, j = 0; i < t.length; i = j) {
      for (j = i + 1; j < t.length && s[j] === s[i];) j++;
      if (!s[i]) continue;
      const [fg, bg, flags] = s[i].split(',');
      const color = c => (c === '' ? null : c[0] === '#' ? c : +c);
      spans.push([at + i, at + j, color(fg), color(bg), +flags]);
    }
    at += t.length + 1;
  }
  return { text: lines.map(l => l.t).join('\n'), spans };
}

// Starts of lines that stand on their own: list items, headings, quotes, prompts, boxes, tool marks.
const OWN_LINE = /^([-*+•●○◆▶>$❯#|⎿✓✔✗✘✻✳✢·]|\d+[.)]\s|[\u2500-\u257f]|PS [A-Z]:|[A-Z]:\\)/;

/** Joins the lines a program broke itself (e.g. Claude Code) and shortens rules. */
const reflow = (lines, cols) => layout(lines.map(t => ({ t, s: Array(t.length).fill('') })), cols).map(l => l.t).join('\n');

// reflow() of lines that carry the look of each character, {t, s}.
function layout(lines, cols) {
  const out = [];
  let last = ''; // the previous line as it was, before anything was joined to it
  for (const { t: raw, s } of lines) {
    const line = raw.trimEnd();
    const rest = line.trimStart(), indent = line.length - rest.length;
    const before = last.trimStart();
    // Where a continuation starts: under the text of the line, behind a list mark.
    const mark = /^([-*+•●]|\d+[.)])\s+/.exec(before)?.[0].length || 0;
    const hang = last.length - before.length + mark;
    // The first word would not have fitted on the previous line: it was broken there. Not a line
    // longer than the terminal (it wrapped that itself) or a word too long to be prose.
    const word = rest.split(' ')[0].length;
    const broken = cols >= 60 && rest && before && indent === hang && !OWN_LINE.test(rest)
      && !/^[\u2500-\u257f]/.test(before) && last.length <= cols && word <= cols / 3 && last.length + 1 + word > cols - 6;
    const looks = s.slice(broken ? indent : 0, line.length);
    if (broken) {
      const to = out[out.length - 1];
      to.t += ' ' + rest;
      to.s.push('', ...looks);
    } else {
      let t = line;
      // From the end, so the places of the earlier rules stay.
      for (const m of [...line.matchAll(/([─━═\-_])\1{11,}/g)].reverse()) {
        t = t.slice(0, m.index + 12) + t.slice(m.index + m[0].length);
        looks.splice(m.index + 12, m[0].length - 12);
      }
      out.push({ t, s: looks });
    }
    last = line;
  }
  while (out.length && !out[out.length - 1].t) out.pop();
  // At most one empty line in a row.
  return out.slice(-MAX_LINES).filter((l, i, all) => l.t || !i || all[i - 1].t);
}

module.exports = { createMirror, reflow };
