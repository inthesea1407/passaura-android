# Published security reports

Every accepted report is published here in full, after the fix ships and with the reporter's agreement. The reporter's name is published as they choose, or as "anonymous".

This directory stays empty until the first accepted report. Do not add sample or placeholder reports.

## File name

`YYYY-MM-DD-<slug>.md`, where the date is the day the report was published and the slug is a short lowercase name of the issue, for example `2027-02-14-vault-lock-bypass.md`.

## Format

Each report has these sections, in this order:

- **Title**: one line.
- **Severity**: Critical, High, Medium or Low, using the table on the program page.
- **Affected versions**: the app versions and versionCode affected.
- **Description**: what the problem is, technically.
- **Impact**: what an attacker could do with it.
- **Reproduction**: the steps the researcher gave, edited only to remove anything that would expose users.
- **Fix**: what changed, and the release and versionCode that carry the fix.
- **Reporter**: the name or alias, or "anonymous".
- **Timeline**: the dates it was reported, acknowledged, fixed and published.

## Rules

- Publish the whole report, not a summary.
- Remove anything that exposes a user: passwords, keys, tokens, personal data, or details of a real user's device.
- Never publish a report the researcher asked to keep private.
- A report is published only after the fix is in a release, unless the researcher and the maintainer agree otherwise.

Program rules and the reward table: https://passaura.vercel.app/security-report
