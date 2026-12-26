# FirstPR

An AI coach that takes beginners from a good first issue to a merged pull request, while they write every line themselves.

**Live:** https://firstpr-peach.vercel.app · sign in with GitHub, no permissions asked

![The Coach page: an issue explained from the repository's code, your route from saved to merged, and where to look first](docs/screenshots/coach.png)

## What it does

Most "good first issues" are already taken, vague, or written for people who know the codebase. FirstPR helps with each step:

| Step | What FirstPR does |
|---|---|
| **Find** | A feed of open good first issues in the languages you read, without an assignee or a linked PR, updated in the last 30 days. Grouped by project: active maintainers first, two issues each, and a button for all the others |
| **Understand** | Explains the issue in plain English: what's asked, how hard it is, first steps, files to read, questions for the maintainer. When the repo has been read, the explanation is grounded in its actual code and docs |
| **Ask** | A chat about the issue. Answers stream in word by word and use the repo's code. It explains and points, but it won't write the fix |
| **Get unstuck** | A 3-step hint ladder: a nudge, then a direction, then a specific pointer. Never the solution |
| **Merge** | All your issues on one trail, with the next step for each. FirstPR finds your PR on GitHub by itself and follows it until it's merged |

| | |
|---|---|
| ![Hints and chat, dark mode](docs/screenshots/hints-chat-dark.png) | ![My issues](docs/screenshots/board.png) |
| ![Landing page and feed](docs/screenshots/landing.png) | ![Coach page on a phone](docs/screenshots/phone.png) |

## How it works

```mermaid
flowchart LR
    B[Browser<br/>React + Vite] -->|"/api/*"| V[Vercel<br/>static site + rewrite]
    V -->|HTTPS| N[Nginx on EC2<br/>ap-south-1]
    N --> API[API container<br/>Express]
    API --> DB[(MongoDB Atlas<br/>users, issues, queue,<br/>code chunks + vectors)]
    W[Worker container<br/>indexing jobs] --> DB
    API -->|explain, hints, chat| G[Gemini]
    API -->|feed, issues, PRs| GH[GitHub API]
    W -->|embeddings| G
    W -->|repo files| GH
```

**The API and the worker never call each other.** The API writes an indexing job into MongoDB and answers at once. The worker takes jobs one at a time and writes back `ready`. They share one Docker image and differ only in their start command.

### Reading a repository (RAG)

1. **Queue:** "Find the files" writes a `queued` ticket (`RepoIndex`). The worker claims the oldest one with a single atomic `findOneAndUpdate`, so two workers can never take the same job.
2. **Lease:** while working, the worker extends `lockedUntil` every 2 minutes. If it crashes, the lease runs out and the job is picked up again. On a normal `docker stop` it puts the job back at once. Failed jobs retry after 2 and then 4 minutes, and give up after 3 tries.
3. **Chunks:** up to 150 code files, cut into 60-line pieces with a 10-line overlap. Each piece is embedded with `gemini-embedding-001` (768 dimensions) and stored with its path and line numbers. Batches are paced to stay under the embedding rate limit.
4. **Search:** the issue text is embedded as a code query, then compared with every chunk (cosine similarity). At most 2 chunks are kept per file, so the top results cover several files. An optional hybrid mode adds BM25 keyword search and merges both lists with Reciprocal Rank Fusion. It can run in Atlas Vector Search or in the API.
5. **Grounding:** the top chunks plus the README and CONTRIBUTING go into the explain prompt. Every file path in the answer is checked against the repo's real files, so a path the model invented is dropped before the user sees it.
6. **Freshness:** once a day the worker compares each repo's latest commit with the indexed one. A changed repo is re-read in the background, and the old index keeps serving users until the new one is ready.
7. **Pre-indexing:** `scripts/preindex.js` queues the ~20 repos that show up most in the feeds, so most users never wait.

Explanations are cached per issue and per commit, so the first person to open an issue pays for it and everyone after gets it free.

### Limits that keep it cheap

- **20 AI uses per user per day.** Explain, a hint, or a chat question costs 1 each, and reading a new repo costs 5. Finding the files for an issue is free: it runs when the page opens, once per repo version, with its own limit of 30 new searches per user per day. The counter is updated with one atomic query, so 40 parallel requests can't overspend it (there's a test for this). If Gemini fails, the use is given back. A read that fails for good gives its 5 back once, also when it fails on a later day, and nobody pays for the same repo twice.
- **Per-user rate limits** on AI routes, with a general limit on the rest.
- Deleting your account keeps today's counter until midnight, so delete-and-sign-up-again doesn't reset it.

## Measured, not guessed

**Retrieval, recall@5** on real merged PRs (gio-del/library, 4 issues, 15 changed files):

| Query type | Files found in top 5 |
|---|---|
| `RETRIEVAL_QUERY` | 10 / 15 (67%) |
| `CODE_RETRIEVAL_QUERY` (used) | 11 / 15 (73%) |

**Grounded vs. plain explanations** (same 4 issues, `gemini-3.1-flash-lite`):

| | Plain (v1) | Grounded in code (v2) |
|---|---|---|
| Files that the real PR changed, named in the explanation | 9 / 15 | 11 / 15 |
| Invented file paths | 1 | 0 |
| Prompt tokens per explanation | ~1.7k | ~9.4k (cached per issue) |

These are small samples (4 issues each), so they show the direction rather than a benchmark. The scripts are in `server/scripts/` (`evalRag.js`, `evalSearch.js`), so the numbers can be re-run.

## Key decisions

| Decision | Why |
|---|---|
| MongoDB as the job queue, not SQS or Redis | Already there and free. One worker doesn't need more. The design splits cleanly if it ever does, since the API and worker only share the database. |
| Vectors in MongoDB, search in the API by default | A few hundred chunks per repo are fast to compare in memory. Atlas Vector Search is ready behind `ATLAS_SEARCH=on` for when it isn't. |
| Hints, not answers | The goal is a person who can contribute, not a merged PR. The prompts refuse to write the fix, and the chat says so when asked. |
| Server-Sent Events for chat | One-way streaming over plain HTTP, through Nginx and Vercel, with no WebSocket server. |
| Sign in with no GitHub scope | FirstPR only needs the public profile. It never sees email, private repos, or a token after sign-in. |
| One t3.micro + Vercel | About ₹1,000 a month, covered by AWS credits. Everything is in containers, so moving is easy. |

## Tests

| Suite | What | Count |
|---|---|---|
| `server/tests` | API, quota under 40 parallel requests, two workers racing for one job, retries and leases, search and RRF, citations, account deletion | 55 |
| `e2e/tests` | The production build and the real API in a browser, with fake Gemini and GitHub: feed, save, board, onboarding, explain + hint + chat, privacy, logout and account switch, repo activity, 404, a hung API | 12 |
| `scripts/smoke-test.sh` | Runs against the Docker build and against production after a deploy | 17 |

CI (GitHub Actions) runs: server tests → client lint and build → browser tests → Docker smoke test → publish the image to GHCR → deploy to EC2 through SSM, once the AWS role is set up (no SSH keys, and GitHub OIDC instead of stored AWS keys).

```powershell
cd server; npm test           # needs MongoDB on localhost:27017
cd e2e; npm test              # uses the Edge that comes with Windows
cd e2e; npm run screenshots   # retakes docs/screenshots and client/public/og.png
```

## Run it locally

You need Node 24, Docker, a [GitHub OAuth app](https://github.com/settings/developers) (callback `http://localhost:5000/api/auth/github/callback`) and a [Gemini API key](https://aistudio.google.com/apikey).

```powershell
copy server\.env.example server\.env    # then fill it in
docker compose up --build               # API on :5000, worker, MongoDB on :27017
cd client; npm install; npm run dev     # http://localhost:5173
```

| Variable | |
|---|---|
| `MONGO_URI` | MongoDB connection string |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Gemini key and the model for explain, hints and chat |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL` | The OAuth app |
| `JWT_SECRET` | At least 32 random characters |
| `CLIENT_URL` | Where to send users after sign-in |
| `GITHUB_API_TOKEN` | Optional. A read-only token raises GitHub's limit from 60 to 5,000 requests an hour |
| `AI_DAILY_LIMIT` | Optional, default 20 |
| `AI_SITE_DAILY_LIMIT` | Optional, default 400: AI uses per day for everyone together, kept below Flash-Lite's free 500 requests a day |
| `USD_INR` | Optional, default 85: only for the paid-tier ₹ estimate in `scripts/usage.js` |
| `MAX_STORED_CHUNKS` | Optional, default 20000 (about 245 MB): above it, the code of the least-used repos is removed so the free Atlas cluster never fills up |
| `EMBED_INDEX_DAILY_LIMIT` | Optional, default 500: embedding requests a day (Gemini's day, from midnight in California) the worker may use to read repos; the rest of the free 1,000 stay for users' searches |
| `SEARCH_MODE`, `ATLAS_SEARCH` | Optional: `hybrid` adds keyword search, `on` uses Atlas Vector Search |

Deploying is described in [deploy/README.md](deploy/README.md).

## Privacy

FirstPR keeps your GitHub username and avatar, your saved issues, and a daily AI counter. Issue text and your questions go to Gemini; your name doesn't. You can remove any saved issue from **My issues**. Details: [/privacy](https://firstpr-peach.vercel.app/privacy).

## License

FirstPR is **source-available, not open source**: you're welcome to read the code and to send pull requests (see [CONTRIBUTING.md](CONTRIBUTING.md)), but running your own copy, publishing it elsewhere, or selling it isn't allowed. See [LICENSE](LICENSE).
