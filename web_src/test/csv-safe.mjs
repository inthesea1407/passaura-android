/* PassAura 3.13 - a CSV export that a spreadsheet cannot execute.
 *
 *   node web_src/test/csv-safe.mjs
 *
 * Review item (1 Jan 2027): an account whose password or note starts with = + - @ becomes a formula in
 * Excel, LibreOffice and Google Sheets. Import a file that carries "=cmd|' /C calc'!A0" as a password,
 * export it, and the person who opens the CSV runs it.
 *
 * The negative cases are the point: every leading character that a spreadsheet treats as a formula
 * has to come out prefixed, and the CSV still has to be valid (commas, quotes and newlines escaped).
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const Csv = require(path.join(here, '..', 'src', 'js', 'csv-safe.js'));

let passed = 0;
let failed = 0;

function check(name, ok) {
  if (ok) { passed++; console.log('ok   - ' + name); }
  else { failed++; console.log('FAIL - ' + name); }
}

check('a plain password is untouched', Csv.escape('Tr0ub4dor&3') === 'Tr0ub4dor&3');
check('Arabic text is untouched', Csv.escape('كلمة المرور') === 'كلمة المرور');
check('an empty cell stays empty', Csv.escape('') === '');
check('null becomes empty', Csv.escape(null) === '');

check('= is prefixed', Csv.escape('=HYPERLINK("http://x")') === '"\'=HYPERLINK(""http://x"")"');
check('the classic Excel command is neutralized', Csv.escape("=cmd|' /C calc'!A0").startsWith("'="));
check('+ is prefixed', Csv.escape('+1 555 0100') === "'+1 555 0100");
check('- is prefixed', Csv.escape('-2+3') === "'-2+3");
check('@ is prefixed', Csv.escape('@SUM(A1)') === "'@SUM(A1)");
check('a leading tab is prefixed', Csv.escape('\t=1') === "'\t=1");
check('a leading carriage return is prefixed', Csv.escape('\r=1') === '"\'\r=1"');

check('a comma is quoted', Csv.escape('a,b') === '"a,b"');
check('a quote is doubled', Csv.escape('say "hi"') === '"say ""hi"""');
check('a newline is quoted', Csv.escape('a\nb') === '"a\nb"');
check('a formula with a comma is both prefixed and quoted', Csv.escape('=A1,B1') === '"\'=A1,B1"');

check('looksLikeFormula sees =', Csv.looksLikeFormula('=1+1'));
check('looksLikeFormula sees +', Csv.looksLikeFormula('+1'));
check('looksLikeFormula sees @', Csv.looksLikeFormula('@x'));
check('looksLikeFormula sees -', Csv.looksLikeFormula('-x'));
check('looksLikeFormula ignores normal text', !Csv.looksLikeFormula('password'));
check('looksLikeFormula ignores an inner =', !Csv.looksLikeFormula('a=b'));

console.log();
console.log('passed ' + passed + '  failed ' + failed);
if (failed > 0) {
  console.log('FAIL');
  process.exit(1);
}
console.log('PASS');
