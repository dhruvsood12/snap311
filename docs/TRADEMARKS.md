# Trademarks and names

This is draft text, not legal advice. A lawyer should review it before any app-store release.

## The Fixline name and logo

Fixline's source code is open source under the MIT License (`LICENSE`). The MIT License gives you rights in the code. It does not give you any rights in the Fixline name, logo or app icon.

The Fixline name, logo and icon belong to Dhruv Sood. If you run your own copy of the code:

- give it a different name and a different logo or icon;
- don't present it as Fixline or as made by Dhruv Sood;
- you may say, truthfully, that it is "based on the Fixline source code".

## City names and marks

SF311, MyLA311 and Get It Done, and the names, seals and logos of the City and County of San Francisco, the City of Los Angeles, the City of San Diego and their departments, belong to their owners.

Fixline uses these names only as plain text, to tell you where you can file a report, as in "Open sf311.org". Fixline does not use any city's logo, seal, icon, colors or app screenshots. Nothing in Fixline means that a city endorses it or works with it.

## Other names

Claude and Anthropic are trademarks of Anthropic. "Written by Claude (AI)" tells you which AI drafted a report. It doesn't mean that Anthropic endorses Fixline. Apple, Google, Convex, Expo, Cloudflare and other names belong to their owners.

## Contact

Fixline, an independent project by Dhruv Sood

To contact us, open an issue in the snap311 project on GitHub, where Fixline's code lives. You need a GitHub account to open one. Issues are public, so don't include personal information.

- snap311 issues on GitHub: https://github.com/dhruvsood12/snap311/issues

---

## Notes for maintainers

- Checked 2026-12-19 against `main` at `219a1c8`, and re-checked 2026-12-21 against `main` at `0d35287` (after PR #210). The app's lockup is "Fixline" (`BRAND` in `mobile/src/components/ui.tsx`). The city destinations this version names are sf311.org (`OpenSf311` in `mobile/src/app/result.tsx`), MyLA311 and Get It Done, each as "Open" and the service's name (`OpenFiling` in the same file, `openFilingLabel` in `mobile/src/filing.ts`, links from `CITY_SERVICES` in `mobile/src/cityService.ts` or the server's filing answer). The report footnote reads "Written by Claude (AI)" (`ReportCard` in the same file).
- The contact is the repo's GitHub Issues page, Dhruv's decision on 2026-12-21. The repo has been public since December 31, 2026, so the link works for everybody.
- `LICENSE` grants rights "to deal in the Software" and doesn't mention trademarks. That MIT carries no trademark licence is the common reading, but it is UNVERIFIED for this case and is a question for the lawyer.
- The CC0 legal code says trademark and patent rights are not waived (https://creativecommons.org/publicdomain/zero/1.0/legalcode, checked 2026-12-17), so using Los Angeles's CC0 data gives no right to the MyLA311 brand.
- Apple's guideline 5.2.1 asks apps not to use protected third-party material such as trademarks without permission, and bars misleading or copycat names or metadata (https://developer.apple.com/app-store/review/guidelines/, checked 2026-12-17). The store listing should avoid SF311, MyLA311, Get It Done and any city seal. Whether "311" in an app name is a problem in itself is a question for the lawyer.
- Whether SF311, MyLA311 and Get It Done are registered marks is UNVERIFIED; no trademark search was run. The text says only that the names "belong to their owners", which holds either way.
- For contributors: don't add city logos, seals or screenshots of city apps to the repo, the app or the README.
