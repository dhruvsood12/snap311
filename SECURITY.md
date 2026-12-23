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
  - **The fix is merged but not live yet.** Writes will go only through our server, which holds the map's write key, refuses any body not declared as JSON and limits each caller and all callers together (`serve/README.md`, "Live-map writes"). Another website's page won't be able to make a visitor's browser write to the map. A script that calls our server directly will still be bounded only by those limits.
  - **None of this applies until** the map is deployed with the key and the app switches to the new routes. Until then, this item stays as written above.
- **San Francisco reports aren't filtered for contacts.** If a sign in the photo shows a web address or a phone number, Claude may repeat it in the report. The filter that blocks this exists only for the other cities, where reports are off ([#252](https://github.com/dhruvsood12/snap311/issues/252)).
- **A website can still make a visitor's browser run `/classify`.** It can't read the answer, but the server does the work, and the call counts against the visitor's own limit ([#322](https://github.com/dhruvsood12/snap311/issues/322)). [serve/README.md](serve/README.md) says what else a website can and can't do.
- **The API doesn't check the host name in a request.** A website can point its own name at a server on localhost or a home network, and then read that server's answers and ask it for reports, as if it were the same site ([#316](https://github.com/dhruvsood12/snap311/issues/316)).
- **The app accepts an API address without HTTPS.** The phone test on a home network uses one, so photos and locations cross that network unencrypted ([#255](https://github.com/dhruvsood12/snap311/issues/255)).

## What is in place
The [architecture page](docs/ARCHITECTURE.md#trust-boundaries) lists who receives what. The API's limits and the rules for its key are in [serve/README.md](serve/README.md). The first full security review of the API and the map is [here](docs/evidence/security-review-2026-12-03.md).
