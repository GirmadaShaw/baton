// Splits a shell command line into simple commands so guards can inspect
// each program call. It is not a full shell: it is built to find calls like
// `git push` or `rm -rf` even when they are chained (&&, ||, ;, |), wrapped
// (sudo, env, timeout, xargs), nested ($(...), backticks) or passed as a string
// to another shell (bash -c, sh -c, powershell -Command, cmd /c, eval).
//
// Bias: when in doubt, return more commands, not fewer. A guard that sees an
// extra fake command may deny something harmless (the agent rephrases); a
// guard that misses a real one lets it through.

const SEPARATORS = new Set([';', '&', '|', '\n', '(', ')']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'fish']);
const POWERSHELLS = new Set(['powershell', 'pwsh']);
// Words that start a compound statement; the real command follows them.
const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'do', 'while', 'until', 'for', 'in', '!', '{', '}', 'time', 'fi', 'done', 'esac']);
// Wrappers that run the rest of the line as the command. Value = how many
// option arguments they take that are not flags (rough, but conservative).
const WRAPPERS = new Set(['sudo', 'command', 'builtin', 'exec', 'nohup', 'nice', 'env', 'xargs', 'timeout', 'stdbuf', 'ionice', 'doas', 'call']);

export function baseName(word) {
  const b = String(word).replace(/\\/g, '/').split('/').pop().toLowerCase();
  return b.replace(/\.(exe|cmd|bat|ps1)$/, '');
}

/**
 * @param {string} src command line
 * @param {{ powershell?: boolean }} [opts] PowerShell quoting: backslash is literal, backtick escapes
 * @returns {{ argv: string[], redirects: { op: string, target: string }[], raw: string }[]}
 */
export function parseCommandLine(src, opts = {}) {
  const out = [];
  tokenize(String(src ?? ''), !!opts.powershell, out, 0);
  return out;
}

function tokenize(src, ps, out, depth) {
  if (depth > 8) return; // nested deeper than any real command; stop rather than loop
  const esc = ps ? '`' : '\\';
  let words = [];
  let redirects = [];
  let word = '';
  let inWord = false;
  let pendingRedirect = null;
  let start = 0;

  const endWord = () => {
    if (!inWord) return;
    if (pendingRedirect) { redirects.push({ op: pendingRedirect, target: word }); pendingRedirect = null; }
    else words.push(word);
    word = ''; inWord = false;
  };
  const endCommand = (i) => {
    endWord();
    if (words.length || redirects.length) finish(words, redirects, src.slice(start, i), ps, out, depth);
    words = []; redirects = []; pendingRedirect = null; start = i + 1;
  };
  // Parse $( ... ) or ( ... ) contents with balanced parentheses; returns end index.
  const balanced = (i, open, close) => {
    let level = 1; let j = i;
    let q = null;
    for (; j < src.length; j++) {
      const c = src[j];
      if (q) { if (c === q) q = null; else if (c === esc && q === '"') j++; continue; }
      if (c === "'" || c === '"') q = c;
      else if (c === esc) j++;
      else if (c === open) level++;
      else if (c === close && --level === 0) break;
    }
    return j;
  };

  for (let i = 0; i < src.length; i++) {
    const c = src[i];

    if (c === esc && i + 1 < src.length) {
      if (src[i + 1] === '\n') { i++; continue; } // line continuation
      word += src[++i]; inWord = true; continue;
    }
    if (c === "'") {
      const j = src.indexOf("'", i + 1);
      const end = j < 0 ? src.length : j;
      word += src.slice(i + 1, end); inWord = true; i = end; continue;
    }
    if (c === '"') {
      let j = i + 1;
      for (; j < src.length && src[j] !== '"'; j++) {
        if (src[j] === esc && j + 1 < src.length) { word += src[++j]; continue; }
        if (src[j] === '$' && src[j + 1] === '(') {
          const e = balanced(j + 2, '(', ')');
          tokenize(src.slice(j + 2, e), ps, out, depth + 1);
          word += src.slice(j, e + 1); j = e; continue;
        }
        if (!ps && src[j] === '`') {
          const e = src.indexOf('`', j + 1);
          const end = e < 0 ? src.length : e;
          tokenize(src.slice(j + 1, end), ps, out, depth + 1);
          word += src.slice(j, end + 1); j = end; continue;
        }
        word += src[j];
      }
      inWord = true; i = j; continue;
    }
    if (c === '$' && src[i + 1] === '(') {
      const e = balanced(i + 2, '(', ')');
      tokenize(src.slice(i + 2, e), ps, out, depth + 1);
      word += src.slice(i, e + 1); inWord = true; i = e; continue;
    }
    if (!ps && c === '`') {
      const e = src.indexOf('`', i + 1);
      const end = e < 0 ? src.length : e;
      tokenize(src.slice(i + 1, end), ps, out, depth + 1);
      word += src.slice(i, end + 1); inWord = true; i = end; continue;
    }
    if (c === '>' || (c === '<' && src[i + 1] !== '(')) {
      // "2>" / "&>" : the fd prefix belongs to the operator, not a word.
      if (inWord && /^(\d+|&)$/.test(word)) { word = ''; inWord = false; } else endWord();
      let op = c;
      while (i + 1 < src.length && '>&|'.includes(src[i + 1]) && op.length < 3) op += src[++i];
      if (/&$/.test(op) && /\d|-/.test(src[i + 1] ?? '')) { // >&2, >&- : fd duplication, no file
        while (i + 1 < src.length && /[\d-]/.test(src[i + 1])) i++;
        continue;
      }
      pendingRedirect = op;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') { endWord(); continue; }
    if (SEPARATORS.has(c)) {
      if (c === '&' && src[i + 1] === '>') { endWord(); continue; } // &> handled as redirect next loop
      endCommand(i);
      if ((c === '&' || c === '|') && src[i + 1] === c) { i++; start = i + 1; }
      continue;
    }
    if (c === '#' && !inWord && !ps) { // comment to end of line
      const e = src.indexOf('\n', i);
      i = (e < 0 ? src.length : e) - 1; continue;
    }
    word += c; inWord = true;
  }
  endCommand(src.length);
}

function finish(words, redirects, raw, ps, out, depth) {
  let argv = words.slice();
  // Strip leading keywords, env assignments and wrappers to reach the real program.
  for (let guard = 0; guard < 20 && argv.length; guard++) {
    const w = argv[0];
    const b = baseName(w);
    if (KEYWORDS.has(w)) { argv.shift(); continue; }
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) { argv.shift(); continue; }
    if (WRAPPERS.has(b)) {
      argv.shift();
      // Skip the wrapper's own options and values (e.g. `timeout 30`, `env -u X`, `sudo -u bob`).
      while (argv.length && (argv[0].startsWith('-') || /^\d+[smhd]?$/.test(argv[0]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[0]))) {
        const opt = argv.shift();
        if (['-u', '-g', '-n', '-I', '-L', '-s', '-k', '-C', '-P', '-d'].includes(opt) && argv.length > 1) argv.shift();
      }
      continue;
    }
    break;
  }
  if (!argv.length && !redirects.length) return;
  out.push({ argv, redirects, raw: raw.trim() });

  // Strings handed to another shell are commands too.
  const b = argv.length ? baseName(argv[0]) : '';
  if (SHELLS.has(b)) {
    const ci = argv.findIndex((a, i) => i > 0 && /^-[a-z]*c[a-z]*$/.test(a));
    if (ci > 0 && argv[ci + 1] != null) tokenize(argv[ci + 1], false, out, depth + 1);
  } else if (POWERSHELLS.has(b)) {
    const ci = argv.findIndex((a, i) => i > 0 && /^-(c|command|encodedcommand|ec)$/i.test(a));
    if (ci > 0 && argv[ci + 1] != null) tokenize(argv.slice(ci + 1).join(' '), true, out, depth + 1);
  } else if (b === 'cmd') {
    const ci = argv.findIndex((a, i) => i > 0 && /^\/[ck]$/i.test(a));
    if (ci > 0) tokenize(argv.slice(ci + 1).join(' '), false, out, depth + 1);
  } else if (b === 'eval' || b === 'invoke-expression' || b === 'iex') {
    tokenize(argv.slice(1).join(' '), ps, out, depth + 1);
  }
}
