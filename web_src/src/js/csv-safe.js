/* PassAura 3.13 - CSV cells that a spreadsheet cannot turn into a formula.
 *
 * Review item (1 Jan 2027): a password, a username or a note that starts with = + - @ (or a tab) is a
 * formula to Excel, LibreOffice and Google Sheets. An imported account can therefore carry
 * "=HYPERLINK(...)" or "=cmd|' /C calc'!A0" into the exported CSV, and the person who opens it runs it.
 *
 * Two layers, and both are needed:
 *  - the dangerous leading character is prefixed with a single quote, which spreadsheets read as text;
 *  - quoting/escaping for commas, quotes and newlines stays as it was, so the CSV is still valid.
 *
 * The rule lives here so it can be tested without a spreadsheet and reused by every exporter.
 */
(function (root) {
  'use strict';

  var RISKY_LEAD = /^[=+\-@\t\r]/;

  /** The cell text a spreadsheet will treat as data, never as a formula. */
  function neutralize(value) {
    var s = value == null ? '' : String(value);
    if (RISKY_LEAD.test(s)) s = "'" + s;
    return s;
  }

  /** The full CSV cell: neutralized, then quoted when it contains a delimiter, a quote or a newline. */
  function escape(value) {
    var s = neutralize(value);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  /** True when this value would have been executed as a formula before neutralize(). */
  function looksLikeFormula(value) {
    return RISKY_LEAD.test(value == null ? '' : String(value));
  }

  var api = { neutralize: neutralize, escape: escape, looksLikeFormula: looksLikeFormula };
  root.PassAuraCsv = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : this);
