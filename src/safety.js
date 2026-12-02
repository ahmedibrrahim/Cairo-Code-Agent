/**
 * Cairo Code Agent - program safety check
 *
 * A C++ program can make the compiler read other files on the computer:
 *   #include "/Users/me/secret.txt"      (the file's text appears in the error messages)
 *   asm(".incbin \"/Users/me/photo.jpg\"") (the file is copied into the program)
 * Programs made with blocks never do this, so the agent refuses programs that
 * include files by a full path or with "..", or use these assembler commands.
 * Normal includes such as <CairoRobot.h> or "myfile.h" are fine.
 */
'use strict';

/** Removes comments (but not text inside "strings") so tricks can't hide. */
function stripComments(code) {
    let out = '', i = 0;
    while (i < code.length) {
        const c = code[i], n = code[i + 1];
        if (c === '"' || c === "'") {                       // a string or character: copy it as it is
            const q = c;
            out += c; i++;
            while (i < code.length && code[i] !== q && code[i] !== '\n') {
                if (code[i] === '\\') { out += code[i++]; }
                out += code[i++] || '';
            }
            out += code[i++] || '';
        } else if (c === '/' && n === '*') {                // /* comment */
            const end = code.indexOf('*/', i + 2);
            i = end === -1 ? code.length : end + 2;
            out += ' ';
        } else if (c === '/' && n === '/') {                // // comment
            while (i < code.length && code[i] !== '\n') i++;
        } else {
            out += c; i++;
        }
    }
    return out;
}

/** Joins lines split with "\", removes comments, and spells "#" one way. */
function normalize(code) {
    return stripComments(code.replace(/\\\r?\n/g, ''))  // line continuations
        .replace(/%:/g, '#')                            // "%:" is another way to write "#"
        .replace(/\?\?=/g, '#')                         // and so is "??="
        .replace(/"\s*"/g, '');                         // "ab" "cd" is the same text as "abcd"
}

const RULES = [
    {
        // #include / #include_next / #import / __has_include with a full path, a home path or ".."
        test: /(#\s*(include|include_next|import)\b|__has_include(_next)?\s*\()\s*[<"]\s*([\/\\~]|[A-Za-z]:|[^>"\n]*\.\.)/,
        why: 'includes a file by its full location on the computer'
    },
    {
        // #include MACRO  (the file name is built from a macro, so it can't be checked)
        test: /#\s*(include|include_next|import)\s+[A-Za-z_]/,
        why: 'builds an include file name from a macro'
    },
    {
        // assembler commands that read files
        test: /\.(incbin|include)\b\s*\\?["']?/i,
        assembler: true,
        why: 'uses an assembler command that reads files'
    }
];

/**
 * Checks a program. Returns null when it's fine, or a short reason when it isn't.
 */
function checkSketch(code) {
    const text = normalize(String(code || ''));
    for (const rule of RULES) {
        if (rule.assembler) {
            // only inside asm(...) / __asm__(...) text
            if (!/\b(asm|__asm__|__asm)\b/.test(text)) continue;
            if (!/\.(incbin|include)\b/i.test(text)) continue;
            return rule.why;
        }
        if (rule.test.test(text)) return rule.why;
    }
    return null;
}

module.exports = { checkSketch };
