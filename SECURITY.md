# Security policy

Fixline is a solo project. It runs from source: there is no app store build and no public API. The one part that runs online is the live map.

## Report a problem
Please don't open a public issue with the details of a security problem.

The route for private reports is GitHub's private vulnerability reporting: open this repository's **Security** tab and choose **Report a vulnerability**. If you don't see that button, private reporting isn't switched on yet. In that case, open an [issue](https://github.com/dhruvsood12/snap311/issues) that says only that you have a security problem to report, with no details, and wait for a private place to send them.

Say what you found, where it is in the code, and how to reproduce it against a copy you run yourself. There is no promised response time.

## In scope
- The API in [serve/](serve/), the map functions in [convex/functions/](convex/functions), the app in [mobile/](mobile/), and the scripts and workflow that build and test them, on `main` or in the latest release.
- Above all: a way to read or spend the Anthropic key, to learn someone's exact location or see their photo, to put harmful text into someone's report, or to change what the public map shows.

Please don't:
- test against the live map, or add or change anything on it. Run your own with `npx convex dev`;
- send anything to a real 311 service;
- collect other people's information.

## Not protected yet
These are known and open. A new way to use one of them is still worth reporting.

- **The live map takes writes from anyone.** There is no sign-in, and the limit of 20 saves and 60 "+1"s a minute is shared by everyone. A script could fill the map with false pins, or use up the limit so that real reports are refused. It could not read a stored address, note or photo, because the map doesn't keep them ([#251](https://github.com/dhruvsood12/snap311/issues/251)).
- **San Francisco reports aren't filtered for contacts.** If a sign in the photo shows a web address or a phone number, Claude may repeat it in the report. The filter that blocks this exists only for the other cities, where reports are off ([#252](https://github.com/dhruvsood12/snap311/issues/252)).
- **Any website can call the API from a visitor's browser.** The API's cross-origin policy is open. The caps on written reports, 30 an hour and 100 a day for everyone together, still limit the cost ([#253](https://github.com/dhruvsood12/snap311/issues/253)).
- **The API serves its interactive documentation pages** to anyone who can reach it ([#254](https://github.com/dhruvsood12/snap311/issues/254)).
- **The app accepts an API address without HTTPS.** The phone test on a home network uses one, so photos and locations cross that network unencrypted ([#255](https://github.com/dhruvsood12/snap311/issues/255)).

## What is in place
The [architecture page](docs/ARCHITECTURE.md#trust-boundaries) lists who receives what. The API's limits and the rules for its key are in [serve/README.md](serve/README.md). The first full security review of the API and the map is [here](docs/evidence/security-review-2026-12-03.md).
