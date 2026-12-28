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
    /** {rev, text}, once everything written so far has been processed. */
    read() {
      return new Promise(resolve => term.write('', () => {
        const buf = term.buffer.active, lines = [];
        for (let i = 0; i < buf.length; i++) {
          const line = buf.getLine(i);
          // A line the terminal wrapped itself belongs to the one before, spaces at the break included.
          const next = buf.getLine(i + 1);
          const text = line.translateToString(!next?.isWrapped);
          if (line.isWrapped && lines.length) lines[lines.length - 1] += text;
          else lines.push(text);
        }
        resolve({ rev, text: reflow(lines, term.cols) });
      }));
    },
  };
}

// Starts of lines that stand on their own: list items, headings, quotes, prompts, boxes, tool marks.
const OWN_LINE = /^([-*+•●○◆▶>$❯#|⎿✓✔✗✘✻✳✢·]|\d+[.)]\s|[\u2500-\u257f]|PS [A-Z]:|[A-Z]:\\)/;

/** Joins the lines a program broke itself (e.g. Claude Code) and shortens rules. */
function reflow(lines, cols) {
  const out = [];
  let last = ''; // the previous line as it was, before anything was joined to it
  for (const raw of lines) {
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
    if (broken) out[out.length - 1] += ' ' + rest;
    else out.push(line.replace(/([─━═\-_])\1{11,}/g, (m, c) => c.repeat(12)));
    last = line;
  }
  while (out.length && !out[out.length - 1]) out.pop();
  return out.slice(-MAX_LINES).join('\n').replace(/\n{3,}/g, '\n\n');
}

module.exports = { createMirror, reflow };
