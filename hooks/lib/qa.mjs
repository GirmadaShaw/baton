// Checks qa-report.md (doc 05 "QA report: minimal, for testers") before the
// reviewer may write it. The report is for QA testers: what to test, how,
// and what was already shown, plus what a human must still check.
import { parse, split } from './frontmatter.mjs';
import { section, specAcs } from './plan.mjs';

export const VERDICTS = ['READY FOR QA', 'NOT READY'];

const rows = (text) => text.split(/\r?\n/).filter((l) => l.trim().startsWith('|') && !/^\|?\s*:?-{2,}/.test(l.trim()));

/**
 * @param {string} qaText the report
 * @param {{ specText: string, mergeOrder: string[], infraTouched: boolean, fixShas: string[] }} ctx
 * @returns {string[]} errors
 */
export function validateQa(qaText, { specText, mergeOrder = [], infraTouched = false, fixShas = [] }) {
  const errors = [];
  const fm = parse(qaText);
  const spec = parse(specText);
  const { body } = split(String(qaText ?? ''));

  if (String(fm.ticket ?? '').toUpperCase() !== String(spec.ticket ?? '').toUpperCase()) errors.push(`frontmatter ticket must be ${spec.ticket}`);
  if (!VERDICTS.includes(fm.verdict)) errors.push(`frontmatter verdict must be one of: ${VERDICTS.join(' | ')}`);
  if (!/^\d{4}-\d{2}-\d{2}/.test(String(fm.date ?? ''))) errors.push('frontmatter date must be YYYY-MM-DD');
  const order = [].concat(fm.merge_order ?? []).map((r) => String(r).toLowerCase());
  if (order.join(',') !== mergeOrder.join(',')) errors.push(`frontmatter merge_order must be [${mergeOrder.join(', ')}] (the touched repos in deploy order)`);

  const tested = section(body, 'Tested');
  const tableRows = rows(tested);
  if (tableRows.length < 2) errors.push('"## Tested" needs a table: # | What | Steps | Expected | Result | Evidence');
  else {
    const head = tableRows[0].toLowerCase();
    for (const col of ['what', 'steps', 'expected', 'result', 'evidence']) if (!head.includes(col)) errors.push(`"## Tested" table needs a "${col}" column`);
    const data = tableRows.slice(1);
    for (const a of specAcs(specText)) {
      if (!data.some((r) => new RegExp(`AC-${a}\\b`).test(r))) errors.push(`AC-${a} has no row in "## Tested"; every AC is tested or marked Not tested with a reason`);
    }
    data.forEach((r, i) => {
      const cells = r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      if (!cells.some((c) => /^(pass|fail|not tested)\b/i.test(c))) errors.push(`Tested row ${i + 1}: Result must be Pass, Fail or Not tested`);
      if (!cells.at(-1)) errors.push(`Tested row ${i + 1}: give the evidence (test name, file:line, evidence/ file) or why there is none`);
    });
    if (fm.verdict === 'READY FOR QA' && data.some((r) => /\|\s*fail\b/i.test(r))) errors.push('verdict is READY FOR QA but a row failed; use NOT READY');
  }

  const manual = section(body, 'Please check manually');
  if (!/^##\s+Please check manually/im.test(body)) errors.push('add "## Please check manually" (what a human must still check; never empty — at least the human PR review)');
  else if (!manual.trim()) errors.push('"## Please check manually" must list at least one item');
  if (infraTouched && !/infra/i.test(manual)) errors.push('infra changed, so "## Please check manually" must list the infra change (doc 06)');

  const fixes = section(body, 'Reviewer fixes');
  if (!/^##\s+Reviewer fixes/im.test(body)) errors.push('add "## Reviewer fixes" (write "None." if there were none)');
  for (const sha of fixShas) if (!fixes.includes(sha)) errors.push(`reviewer fix commit ${sha} must be listed under "## Reviewer fixes"`);

  if (!/QA PASS\s*≠\s*safe to merge|QA PASS is not the same as safe to merge/i.test(body)) errors.push('end with the line: "QA PASS ≠ safe to merge — the human PR review is still required."');
  return errors;
}
