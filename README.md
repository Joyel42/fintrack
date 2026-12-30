# fintrack

A personal finance tracker for iOS and Android, built with Expo and React Native. It turns bank SMS alerts into categorized transactions, then tracks budgets, spending insights, credit cards and money lent or borrowed. All data stays on the device in SQLite.

## Features

- **SMS capture**: paste a bank message, or send it from an iOS Shortcut through a deep link (`fintrack://sms?text=…`). The parser pulls out the amount, debit or credit, date, account last 4 digits, counterparty and channel (UPI, card and so on). Repeat messages are saved only once.
- **Cloud inbox (optional)**: a small Cloudflare Worker ([inbox-worker/](inbox-worker/)) holds messages posted by the Shortcut until the app collects them on open or on pull-to-refresh.
- **Review and categorize**: a step-by-step review flow for transactions that need a category. Merchant labels and categories are remembered for later payments.
- **Categories**: expense and income categories with sub-categories, icons, colours and a custom order.
- **Budgets**: monthly limits per category, with local notifications when spending crosses a threshold.
- **Insights**: charts and drill-down by category over any date range.
- **Plan**: budgets, categories, credit cards and a lend & borrow ledger.
- **Lend & split**: mark a payment as lent, or split it equally or by custom amounts, with or without you. The full payment still counts as spending, in its own category with a Lent tag you can filter by; repayments count as income, and what each person owes is tracked in the ledger, linked to the payment.
- **Import**: bring in history from Excel (`.xlsx`) or CSV files.
- **Privacy**: optional Face ID or fingerprint lock. The inbox secret is kept in the keychain (`expo-secure-store`), never in backups.
- **Customizable layout**: reorder or hide cards on each page. Light and dark appearance.

## Tech stack

| Area | Choice |
| --- | --- |
| Framework | Expo SDK 58, React Native 0.88, React 19 |
| Navigation | Expo Router (file-based, `src/app/`) |
| Storage | `expo-sqlite` (local), `expo-secure-store` (secrets) |
| UI | Reanimated, Gesture Handler, `react-native-svg` charts |
| Updates and builds | EAS Build, EAS Update |
| Inbox backend | Cloudflare Workers + KV |

## Project structure

```
src/
  app/            Screens (Expo Router). Every file is a route.
    (tabs)/       Home, Transactions, Insights, Plan
    _layout.tsx   Root stack, theme, biometric lock, deep-link listener
  components/     Shared UI (charts, sheets, pickers, review flow, …)
  db/db.ts        SQLite schema, migrations, queries and SMS ingestion
  parser/         Bank SMS parser and merchant-name normalization
  *.ts            Domain logic: budgets, analytics, imports, inbox sync, layout, …
test/             Plain Node tests for the pure logic (no test framework)
inbox-worker/     Cloudflare Worker for the optional cloud inbox
assets/           App icons and splash
```

Screens stay thin. Logic that can be tested without React Native lives in plain `.ts` modules in `src/`, and each one has a matching test in `test/`.

## Getting started

Requirements: Node.js, and either an iOS or Android device or simulator.

```bash
npm install
npx expo start
```

The app uses native modules (SQLite, biometrics, notifications, secure store), so use a [development build](https://docs.expo.dev/develop/development-builds/introduction/) instead of Expo Go:

```bash
npx expo run:ios        # or run:android, builds locally
# or in the cloud:
npx eas-cli@latest build --profile development
```

Settings → sample data loads demo transactions so you can explore the app without real messages.

### Adding dependencies

Always use `npx expo install <package>`, not `npm install <package>`, so versions match the Expo SDK.

## Development

```bash
npx expo lint           # lint
npx tsc --noEmit        # typecheck
npx expo-doctor         # check dependency and config problems
```

### Tests

Each test file is a standalone script using `node:assert`. Run one with `tsx`:

```bash
npx tsx test/parser.test.ts
```

Run them all:

```bash
for f in test/*.test.ts; do npx tsx "$f" || exit 1; done
```

Parser tests use synthetic messages in real bank formats. Never commit real SMS text or account numbers.

### Native folders

`ios/` and `android/` are generated (Continuous Native Generation) and gitignored. Do not edit them. Configure native behavior in [app.json](app.json) and config plugins.

## Cloud inbox

Optional. It lets an iOS Shortcut forward bank messages without opening the app. For deploy steps, Shortcut setup and secret rotation, see [inbox-worker/README.md](inbox-worker/README.md). After deploying, enter the Worker URL and secret in **Settings → Cloud inbox**.

Never commit the inbox secret. `inbox-worker/secret.txt` is gitignored.

## Releasing

Builds and over-the-air updates go through EAS:

```bash
npx eas-cli@latest build --platform ios|android
npx eas-cli@latest update --branch <branch>
```

The runtime version follows the app version (`runtimeVersion.policy: appVersion`). Bump `version` in [app.json](app.json) whenever native code or dependencies change, so old binaries don't get incompatible updates.

## License

See [LICENSE](LICENSE).
