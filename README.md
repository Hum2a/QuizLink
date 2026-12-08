# QuizLink

**Host a live quiz, join with a room code, and see the leaderboard move as people answer.**

[![Live demo](https://img.shields.io/badge/demo-live-success?style=for-the-badge)](https://quizlink.pages.dev)
[![Version](https://img.shields.io/badge/version-0.1.0-green?style=for-the-badge)](https://github.com/Hum2a/QuizLink/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=for-the-badge)](LICENSE)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?style=for-the-badge&logo=cloudflare&logoColor=white)](https://workers.cloudflare.com)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)

[Live demo](https://quizlink.pages.dev) · [Documentation](docs/START_HERE.md) · [Report a bug](https://github.com/Hum2a/QuizLink/issues/new?template=bug_report.md) · [Request a feature](https://github.com/Hum2a/QuizLink/issues/new?template=feature_request.md)

QuizLink is a multiplayer quiz app: players register, hosts start a room, and everyone plays over WebSockets. Accounts, quizzes, and history live in PostgreSQL. The API runs on Cloudflare Workers with a Durable Object per game room, and the React client is built for Cloudflare Pages.

Current release: **0.1.0**. The public site is [https://quizlink.pages.dev](https://quizlink.pages.dev).

## Contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Scripts](#scripts)
- [Project structure](#project-structure)
- [Deployment](#deployment)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [Security](#security)
- [Licence](#licence)
- [Contact](#contact)

## Features

**Play**

- Register, sign in, and reset a password with a token
- Join or host a room with a short code
- Answer in real time; the host advances questions and reveals results
- Live lobby with player icons, an activity feed, and host controls (kick, mute, close the room)
- Keyboard shortcuts for choosing and submitting an answer
- Personal dashboard, profile, and saved game stats
- Achievements, quiz recommendations, and a social hub (friends, activity, notifications, leaderboard)
- Light, dark, and system themes
- A mobile quiz browser and gesture-based play flow

**Create and run quizzes**

- Create, edit, browse, and preview quizzes
- Autosave while editing
- Categories, search, and filters
- Per-quiz and system analytics for admin and developer roles
- Role-based access (`admin`, `developer`) and a developer dashboard for role permissions

## Tech stack

| Layer | Tools |
| --- | --- |
| Client | React 19, TypeScript 5.9, Vite 7, React Router 6, React Icons |
| API | Cloudflare Workers, Durable Objects (WebSocket game rooms) |
| Data | Neon PostgreSQL (`@neondatabase/serverless`), SQL in `db/` |
| Auth | JWT, SHA-256 password hashes, protected routes |
| Delivery | Cloudflare Pages, GitHub Actions (test, CodeQL, deploy, release) |

`server/` is an older Express and Socket.IO process. Day-to-day development uses the Worker in `workers/`.

## Getting started

### Prerequisites

- Node.js 18 or newer
- npm
- A [Neon](https://neon.tech/) Postgres database for anything that reads or writes accounts and quizzes
- A [Cloudflare](https://dash.cloudflare.com/) account when you deploy Workers or Pages

### Install

```bash
git clone https://github.com/Hum2a/QuizLink.git
cd QuizLink
npm install
npm install --prefix workers
npm run setup:env
```

`npm run setup:env` copies `config/env.local.template` to `.env.local` and `config/env.production.template` to `.env.production`.

### Environment variables

Do not commit real secrets. `.env.local`, `.env.production`, and `workers/.dev.vars` are local only.

**Client** (from `config/env.local.template`):

| Name | Local example |
| --- | --- |
| `VITE_API_URL` | `http://127.0.0.1:8787` |
| `VITE_WS_URL` | `ws://127.0.0.1:8787` |

Production templates point these at the deployed Worker. Optional commented keys (`VITE_ADMIN_USERNAME`, `VITE_ADMIN_PASSWORD`, `VITE_ENABLE_ANALYTICS`, `VITE_ENABLE_DEBUG`) stay unset unless you need them.

**Worker** (copy `workers/.dev.vars.template` to `workers/.dev.vars`):

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon connection string (`postgresql://…?sslmode=require`) |
| `JWT_SECRET` | Signing secret for auth tokens. Use a long random value locally and a Wrangler secret in production |

In production, set Worker secrets with Wrangler (`wrangler secret put DATABASE_URL` and `wrangler secret put JWT_SECRET`). Hyperdrive is optional and commented out in `workers/wrangler.toml`.

Apply the schema in `db/schema.sql` (and migrations under `workers/migrations/`) to your Neon database before exercising accounts, quizzes, or social features. See [docs/COMPLETE_SETUP.md](docs/COMPLETE_SETUP.md).

### Run

```bash
npm run dev:worker   # API + Durable Object on http://127.0.0.1:8787
npm run dev          # Vite on http://localhost:5173
```

Open [http://localhost:5173](http://localhost:5173), register, and create or join a game. The public demo is [https://quizlink.pages.dev](https://quizlink.pages.dev).

## Scripts

From the repository root:

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server |
| `npm run dev:worker` | `wrangler dev` in `workers/` |
| `npm run build` | Typecheck and production client build |
| `npm run build:prod` | Same build with Vite `--mode production` |
| `npm run preview` | Serve the built client locally |
| `npm run lint` | ESLint |
| `npm test` | Placeholder; there is no test suite yet |
| `npm run setup:env` | Copy env templates into `.env.local` and `.env.production` |
| `npm run deploy:worker` | Deploy the Worker |
| `npm run deploy:pages` | Build and deploy Cloudflare Pages project `quizlink` |
| `npm run deploy:all` | Worker, then Pages |
| `npm run release:patch` / `release:minor` / `release:major` | Semantic version bump via `release.sh` |
| `npm run release:current` | Tag the current version |

Worker-only:

| Command | What it does |
| --- | --- |
| `npm run migrate --prefix workers` | Run SQL migrations |
| `npm run create-admin --prefix workers` | Create the first admin user |

Shell helpers live in `scripts/` (`deploy-all.sh`, `deploy-all.ps1`, `pre-release.sh`, `pre-release.ps1`, `setup-env-files.*`, `start-client.bat`, `start-server.bat`). Release entry points are `release.sh` and `release.ps1`. Details: [docs/RELEASE_GUIDE.md](docs/RELEASE_GUIDE.md).

## Project structure

```
QuizLink/
├── src/                 # React client
│   ├── components/      # Lobby, play view, quiz editor pieces, social UI
│   ├── pages/           # Routes (dashboard, auth, admin, social, mobile)
│   ├── contexts/        # Theme, achievements, recommendations, social
│   ├── hooks/           # Navigation, autosave, gestures, permissions
│   ├── services/        # API and auth clients
│   └── navigation.tsx   # Route table
├── workers/             # Cloudflare Worker
│   └── src/             # HTTP API, auth, admin, game-room Durable Object
├── server/              # Legacy Express + Socket.IO server
├── db/                  # schema.sql, seed SQL
├── config/              # Pages config and env templates
├── scripts/             # Deploy, env, and release helpers
├── docs/                # Setup, architecture, and operations guides
└── .github/             # Actions, issue templates, CODEOWNERS
```

A longer map is in [docs/PROJECT_STRUCTURE.md](docs/PROJECT_STRUCTURE.md). How the edge, Durable Objects, and database fit together: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```
Cloudflare Pages (React)  --HTTPS / WSS-->  Worker + GameRoom Durable Object
                                                    |
                                                    v
                                              Neon PostgreSQL
```

## Deployment

Local one-shot scripts (they call the npm deploy scripts; you need Wrangler auth and a filled-in production env):

```bash
./scripts/deploy-all.sh      # Linux and macOS
./scripts/deploy-all.ps1     # Windows
```

Or deploy one side:

```bash
npm run deploy:worker
npm run deploy:pages
```

GitHub Actions in `.github/workflows/` cover lint/build (`test.yml`), CodeQL, deploy, and release. Read [docs/DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md) and [docs/ENV_SETUP_GUIDE.md](docs/ENV_SETUP_GUIDE.md) before the first production push. Workflows expect repository secrets already configured in GitHub; this README does not list secret values.

## Documentation

| Guide | Use it for |
| --- | --- |
| [docs/START_HERE.md](docs/START_HERE.md) | First-time setup |
| [docs/COMPLETE_SETUP.md](docs/COMPLETE_SETUP.md) | Database and accounts end to end |
| [docs/ENV_SETUP_GUIDE.md](docs/ENV_SETUP_GUIDE.md) | Environment variables |
| [docs/AUTH_GUIDE.md](docs/AUTH_GUIDE.md) | Login, tokens, admin auth |
| [docs/USER_ACCOUNTS_GUIDE.md](docs/USER_ACCOUNTS_GUIDE.md) | Profiles and gameplay from a player’s side |
| [docs/ADMIN_SETUP.md](docs/ADMIN_SETUP.md) | Admin access |
| [docs/ADMIN_FEATURES.md](docs/ADMIN_FEATURES.md) | What the admin UI covers |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Runtime design |
| [docs/PRODUCTION_ARCHITECTURE.md](docs/PRODUCTION_ARCHITECTURE.md) | Production layout |
| [docs/DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md) | Shipping to Cloudflare |
| [docs/RELEASE_GUIDE.md](docs/RELEASE_GUIDE.md) | Versions and tags |
| [docs/QUICK_START.md](docs/QUICK_START.md) | Short path once tools are installed |

[PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md) and [REPO_GUIDE.md](REPO_GUIDE.md) are longer orientation notes kept at the repository root.

## Contributing

Issues and pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md). Questions about using the project: [SUPPORT.md](SUPPORT.md).

1. Fork [Hum2a/QuizLink](https://github.com/Hum2a/QuizLink).
2. Branch from `master`.
3. Keep changes focused, and run `npm run lint` and `npm run build`.
4. Open a pull request using the template.

## Security

Please report vulnerabilities in private, not in a public issue. The process is in [SECURITY.md](SECURITY.md). You can also open a [GitHub security advisory](https://github.com/Hum2a/QuizLink/security/advisories/new).

## Licence

[MIT](LICENSE). Copyright (c) 2025 QuizLink Contributors.

## Contact

Humza Butt — GitHub [@Hum2a](https://github.com/Hum2a)

- Repository: [https://github.com/Hum2a/QuizLink](https://github.com/Hum2a/QuizLink)
- Live app: [https://quizlink.pages.dev](https://quizlink.pages.dev)
- Issues: [https://github.com/Hum2a/QuizLink/issues](https://github.com/Hum2a/QuizLink/issues)
