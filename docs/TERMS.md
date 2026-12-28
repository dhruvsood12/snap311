# Terms of Use

Fixline, an independent project by Dhruv Sood

Last updated: December 28, 2026

In these terms, "we" means Dhruv Sood, who runs Fixline. These terms are an agreement between you and us. By using Fixline, you agree to them. If you don't agree, please don't use Fixline.

## What Fixline is

Fixline is a free app. You photograph a street problem. Fixline suggests what kind of problem it is and where to report it, checks public city data and can draft a report for you to file. This version works in California. It checks for open city reports in San Francisco, Los Angeles and San Diego. Elsewhere it only names the city or county and, for some, links to its page for reporting problems. Where Fixline can't draft a report yet, it says so. Fixline doesn't tell state highways and freeways apart from local streets. Caltrans usually looks after those, not the city or county.

## Who can use Fixline

You must be 13 or older to use Fixline.

## Not affiliated with any city or 311

Fixline is not made, run or endorsed by the City and County of San Francisco, the City of Los Angeles, the City of San Diego, any other city or county, or the State of California. It is not part of SF311, MyLA311, Get It Done or any other 311 service. City and service names appear only to tell you where you can file.

## Not for emergencies

Fixline is not an emergency service, and no one watches what you send. If anyone is in danger, call 911. Call 911 too for a fire, a gas leak, a downed power line or a crime in progress.

## You decide whether to file

Fixline never files a report or contacts a city for you. It gives you text to copy and, for some places, a link to the city's or county's page for reporting problems. Whether you file, and what you send, is up to you.

## Reports drafted by AI

Reports marked Written by Claude (AI) are drafted by Claude, an AI made by Anthropic. AI can get facts wrong, misread a photo or leave things out. The suggested category and agency can be wrong too. Before you file, read the report, fix anything that is wrong and remove anything you don't want to send. You are responsible for what you file.

## Acceptable use

- Report only real problems that you have seen. Don't file or add false, joke or repeat reports.
- Don't put personal information about other people in your note, such as their names, contact details or license plates.
- Only send photos you have the right to share. Where you can, keep faces and license plates out of the frame.
- Don't use Fixline or the live map to target or harass anyone, or to point at a particular home or person.
- Don't try to overload, break or bulk-copy the service, or get around its limits.

We may remove any map entry, and block use that breaks these rules, without notice.

## Your photos and notes

You keep your rights in your photos and notes. You let us use them only to run Fixline for you, as the Privacy Policy describes, including sending them to the companies it lists.

## City data

Fixline uses public open data as the cities publish it: San Francisco's 311 Cases on DataSF, Los Angeles's MyLA311 Cases and San Diego's Get It Done requests. City data can be incomplete, late or wrong. Fix times are past averages, not promises. Cities decide what gets fixed and when. No city checks or endorses what Fixline shows.

## Names and trademarks

SF311, MyLA311, Get It Done and the names and seals of cities belong to their owners. Fixline uses city and service names only as plain text, to tell you where you can file. Claude and Anthropic are trademarks of Anthropic. Apple, Google, Convex, Expo and other names belong to their owners. Naming them doesn't mean they endorse Fixline.

Fixline's source code is under the MIT License. That license covers the code only. It gives no rights in the Fixline name or logo.

## No warranty

Fixline is provided "as is" and "as available", without warranties of any kind, express or implied, to the fullest extent the law allows. We don't promise that Fixline is accurate, available or free of errors, that a report reaches the right department, or that anything gets fixed.

## Limits on liability

To the fullest extent the law allows, we are not liable for any indirect, incidental, special or consequential loss, or for any loss that comes from relying on Fixline, its city data or its reports. Some places don't allow these limits, so they may not apply to you. Nothing in these terms limits rights that the law says can't be limited.

## Changes and ending

If these terms change, we update this page and the date at the top. If you keep using Fixline after that, the new terms apply. We may change or stop Fixline at any time.

## Governing law

California law governs these terms, without regard to its conflict-of-law rules.

## If part of these terms is invalid

If a court finds any part of these terms unenforceable, the rest of these terms stays in effect.

## Contact

Fixline, an independent project by Dhruv Sood

To contact us, open an issue in the snap311 project on GitHub, where Fixline's code lives. You need a GitHub account to open one. Issues are public, so don't include personal information.

- snap311 issues on GitHub: https://github.com/dhruvsood12/snap311/issues

---

## Notes for maintainers (not part of the terms)

- Everything above the rule is `TERMS` in `mobile/src/policyText.ts`, which the Terms screen (`mobile/src/app/terms.tsx`) shows. Change that file first, then copy the text here. `mobile/scripts/policy.test.mjs` fails if the two differ.
- This is draft text, not legal advice. A lawyer should review it before any app-store release. Points for that review: whether to add a dollar cap to the liability section, which California consumer protections can't be waived, and venue for disputes. The minimum age is set: 13 or older ("Who can use Fixline" above).
- No sentence here depends on the map backend deploy. The deploy-dependent text is only in the privacy policy's "The live map" section.

### Where each statement comes from

| Statement | Code |
|---|---|
| This version works in California | `mobile/src/place.ts` (`placeFix` takes a point `PLACE_CITIES` or `inCalifornia` holds) |
| It checks for open city reports in San Francisco, Los Angeles and San Diego; elsewhere it only names the city or county and, for some, links to its page for reporting problems | `serve/cities/sf.py`, `serve/cities/la.py` and `serve/cities/sd.py` against `serve/cities/generic.py`; `mobile/src/cityService.ts` (`answerFor` drops any city data for another place, `offersReport` never offers a report there). The links are those of the 12 places with `takes` in `contracts/jurisdictions/ca_generic.json` (`openReportPageLabel` in `mobile/src/filing.ts`). Dhruv approved the words on 2026-12-28 (`docs/DECISIONS.md`) |
| It doesn't tell state highways and freeways apart from local streets | `serve/geo/resolver.py` knows city and county lines only; `contracts/jurisdictions/caltrans.json` never answers a `/context` (`answering` in `serve/packs.py`) |
| Where Fixline can't draft a report yet, it says so | `serve/app.py` (`report` answers not yet for a point outside San Francisco unless `REPORT_V2_CITIES` lists its city, which `serve/claude_report.py` `v2_enabled` reads, empty by default); `docs/DECISIONS.md` (2026-12-19, Q4: Los Angeles and San Diego reports stay off until the new report writer passes its pre-registered test); the app shows `writerOffText` (`mobile/src/a11yText.ts`) |
| Not part of SF311, MyLA311, Get It Done or any other 311 service | the filing links open the city's or county's own page, or for Rancho Cucamonga, Hayward and San Joaquin County a page on a company's site, with `Linking.openURL` (`OpenSf311`, `OpenFiling` in `mobile/src/app/result.tsx`) |
| Fixline never files | `mobile/src/app/result.tsx` opens the city site with `Linking.openURL` (`OpenSf311`, `OpenFiling`) and copies text with `expo-clipboard`; nothing posts to a city. `CLAUDE.md` hard rule 7 |
| Call 911 | the emergency card's Call 911 button (`mobile/src/app/result.tsx`), the *In danger? Call 911* link on Report and in the bar at the top of Result (`mobile/src/components/DangerLink.tsx`) and the late alert (`mobile/src/lateWarning.ts`) each dial `tel:911`; `serve/claude_report.py` sets `emergency` |
| Written by Claude (AI) | `mobile/src/app/result.tsx` (`ReportCard` footnote); model `claude-opus-5-5` unless `REPORT_MODEL` is set, `serve/claude_report.py` |
| City data as published | `serve/citydata.py` (DataSF 311 Cases), `serve/cities/la.py` (MyLA311 Cases 2026), `serve/cities/sd.py` (Get It Done open requests); see `docs/DATA_SOURCES.md` |
| City and service names as plain text | see `docs/TRADEMARKS.md` |
| MIT covers the code only | `LICENSE` |
