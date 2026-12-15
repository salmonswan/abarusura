# Journey: club staff enter a fixture
User: club staff with a Directus staff account
Steps:
1. Sign in to the Directus admin.
2. Create a fixture, fill in the kick-off, team, opponent and home or away, and set it to published.
3. After the match, add both scores.
Expect: The published fixture shows on the site as the next fixture and on Fixtures. With scores it shows as a result. A draft fixture never shows on the site.
Failure paths:
- Not signed in: the fixtures can be read on the site but not created, changed or deleted.
- A visitor or an account without admin app access: only published fixtures are readable, including GraphQL lists and aggregate counts. Fixture GET and SEARCH responses omit count metadata so filters cannot probe drafts, including percent-encoded collection names, trailing slashes and doubled slashes after items. System data (users, roles, policies, permissions, settings, files, activity, revisions) is refused, and REST and GraphQL aggregates and groupings never count drafts.
- Staff account: it can change fixtures but cannot see other users or change settings.
- Marketplace install and reinstall are refused for visitors and staff; WebSockets are off.
- A men's or women's fixture with no opponent: Directus refuses it and says the opponent is needed.
- A request from a site that is not the preview: the browser refuses it (CORS).
Covered by: frontend/e2e/directus-access.spec.ts
