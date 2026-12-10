# Run Fair Elections with Ranked Choice Voting 🗳️

[Check it out!](https://elections.frankegan.com)

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Local Development

When developing the API urls are automatically set by .env files to point to `localhost:8080`. The easiest way to configure a local elections-api server is by following the [Docker configuration guide](https://github.com/fegan104/elections-api).

## UI Tests

End-to-end tests live in `e2e/` and use [Playwright](https://playwright.dev). They run against the production static build, with the elections API and Firebase Auth mocked in the browser, so no backend or network is needed.

```bash
npx playwright install chromium   # once
npm run test:e2e                  # build, then run every test
npm run test:e2e:only             # re-run against the existing out/ build
npx playwright test --ui          # interactive runner
```

Tests marked `test.fail()` document known bugs; they will turn red once the bug is fixed, which is the cue to remove the marker.

## Technologies

This web app is a statically exported Next.js project with hosting and authentication provided by Firebase. Details on the back end elections-api can be found in a [separate GitHub repository](https://github.com/fegan104/elections-api).
