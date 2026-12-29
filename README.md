# FirstPR

**An AI coach that helps you make your first open-source contribution. You write every line yourself.**

[Open FirstPR](https://firstpr-peach.vercel.app). You can look at all issues and read saved explanations without an account. To save an issue or use the AI coach, sign in with GitHub. It asks for no extra permissions.

![The Coach page: the status of the issue on GitHub, your route from saved to merged, and an explanation in simple words](docs/screenshots/coach.png)

## Why it exists

Many projects mark easy tasks as "good first issue". But for a beginner, these tasks are often not easy. Somebody has already taken the issue, or the text is written for people who know the project.

FirstPR finds issues that are still free, explains them in simple words, and helps when you are stuck. It never writes the fix.

## How it helps

| Step | What you get |
|---|---|
| **1. Find** | Open issues in JavaScript, TypeScript, Python, Java and Go. Nobody is assigned, no pull request is linked, and each one was active in the last 30 days. Projects with active maintainers come first. |
| **2. Understand** | The coach explains what happens now, what the author wants, how hard it is, and which words you need to know. The page also checks on GitHub if the issue is still free. |
| **3. Fix** | One task at a time: tell the maintainer, write the fix, open the pull request. If you are stuck, there are three hints: where to look, what to look for, and a short plan without code. You can also ask your own questions. |
| **4. Review** | FirstPR finds your pull request on GitHub and shows what to do while the maintainer reads it. |
| **5. Merged** | Your fix is in the project. **My issues** shows all your issues and the next step for each one. |

| | |
|---|---|
| ![Hints and chat in dark mode](docs/screenshots/hints-chat-dark.png) | ![My issues: every issue with its next step](docs/screenshots/board.png) |
| ![The landing page](docs/screenshots/landing.png) | ![The Coach page on a phone](docs/screenshots/phone.png) |

## How it works

```mermaid
flowchart LR
    B[Browser<br/>React + Vite] -->|"/api/*"| V[Vercel<br/>website + rewrite]
    V -->|HTTPS| N[Nginx on EC2<br/>Mumbai]
    N --> API[API container<br/>Express]
    API --> DB[(MongoDB Atlas<br/>users, issues, queue,<br/>code + vectors)]
    W[Worker container<br/>reads repositories] --> DB
    API -->|explanations, hints, chat| G[Gemini]
    API -->|issues, pull requests| GH[GitHub API]
    W -->|embeddings| G
    W -->|code files| GH
```

The API and the worker never call each other. The API puts a job in MongoDB and answers at once. The worker takes one job at a time. Both use the same Docker image with a different start command.

### The coach's language

Every explanation, hint and answer follows [one set of writing rules](server/prompts/language.js): 15 words in a sentence, everyday words, and a simple meaning for each technical word.

The server [checks each explanation and hint](server/utils/plainLanguage.js) before a student sees it. If the sentences are too long or the words too formal, Gemini gets one more try. It also gets one more try if it names a command that it was never shown. A step that still has such a command is left out.

### Reading a project's code

The coach can explain an issue from its text alone. With **Read the code**, it also uses the project's real code.

1. The worker reads up to 150 files and cuts them into pieces of 60 lines.
2. Each piece becomes a vector, a list of numbers that stands for its meaning.
3. For each issue or question, FirstPR finds the pieces that match best and gives them to Gemini, together with the README and CONTRIBUTING files.
4. FirstPR checks the files that Gemini suggests. A file that does not exist in the project is dropped.

<details>
<summary><b>More about the worker and the search</b></summary>

- **Queue:** a job is one MongoDB document (`RepoIndex`). The worker claims it with one atomic `findOneAndUpdate`, so two workers can never take the same job.
- **Lease:** a job is locked for 15 minutes, and the worker renews the lock every 2 minutes. If the worker crashes, the lock runs out and the job starts again. On `docker stop`, the job goes back to the queue at once.
- **Retries:** a failed job is tried again after 2 and then 4 minutes, or later if GitHub asks for that. After 3 tries it fails, and the user gets the AI uses back.
- **Pieces:** 60 lines with an overlap of 10 lines, embedded with `gemini-embedding-001` in 768 dimensions.
- **Search:** cosine similarity, with at most 2 pieces from each file. `SEARCH_MODE=hybrid` adds BM25 keyword search and merges both lists with Reciprocal Rank Fusion. `ATLAS_SEARCH=on` moves the search to Atlas Vector Search.
- **Updates:** once a day, the worker checks the projects that somebody used in the last 7 days. If the code changed, it reads it again. The old version stays in use until the new one is ready.
- **Prepared projects:** `server/scripts/preindex.js` queues the 20 projects that appear most in the feed.

</details>

### Limits

FirstPR runs on Gemini's free tier, so AI use has limits.

- **Each user has 20 AI uses a day.** An explanation, a hint or a question costs 1. Reading a project's code costs 5.
- **All users together have 400 AI uses a day.**
- **If the AI fails, you get the use back.**
- **Explanations are shared.** The first person who opens an issue uses 1 AI use. For everybody after that, the explanation is free.

The counter changes in one atomic step. A test sends 40 requests at the same time and checks that nobody can go over the limit.

## Measurements

These samples are small. They show a direction and are not a benchmark.

**Does the language get simpler?** We compared the main part of the explanations, all from `gemini-3.1-flash-lite`. The old rules had 9 real issues and the new rules had 10. Five issues were in both groups.

| | Old rules | New rules |
|---|---|---|
| Average words in a sentence | 19.9 | 10.5 |
| Sentences with more than 15 words | 22 of 30 | 2 of 102 |

**Does reading the code help?** We compared the explanations of 4 real issues with the pull requests that fixed them. This was before the new language rules.

| | Text of the issue only | With the code |
|---|---|---|
| Changed files that the explanation named | 9 of 15 | 11 of 15 |
| Invented file paths | 1 | 0 |
| Input tokens for one explanation | about 1,700 | about 9,400 |

**Does the search find the right files?** Files from the real pull requests that appear in the first 5 results (4 issues of `gio-del/library`):

| Type of query | Files found |
|---|---|
| `RETRIEVAL_QUERY` | 10 of 15 |
| `CODE_RETRIEVAL_QUERY` (used) | 11 of 15 |

The scripts for the last two are `evalRag.js` and `evalSearch.js` in [server/scripts](server/scripts).

## Why it is built this way

| Decision | Reason |
|---|---|
| Hints, not answers | The goal is a person who can contribute, not only a merged pull request. |
| Sign-in without extra permissions | FirstPR needs only your public profile. It cannot see your email or private repositories. |
| MongoDB as the job queue | It was already there, and one worker does not need more. |
| Vector search inside the API | A project has only a few hundred pieces, so comparing them in memory is fast. |
| Server-Sent Events for the chat | The text goes only one way. It works over plain HTTP, without a WebSocket server. |
| One small server and Vercel | It costs about ₹1,000 a month, paid with AWS credits. |

## Run it locally

You need:

- Node 24 and Docker
- a [GitHub OAuth app](https://github.com/settings/developers) with the callback `http://localhost:5000/api/auth/github/callback`
- a [Gemini API key](https://aistudio.google.com/apikey)

**1. Make the settings file**, then fill it in:

```bash
cp server/.env.example server/.env
```

**2. Start the API, the worker and MongoDB:**

```bash
docker compose up --build
```

**3. Start the website** in a second terminal:

```bash
cd client
npm install
npm run dev
```

Then open http://localhost:5173. For this, `CLIENT_URL` in `server/.env` must be `http://localhost:5173`.

| Setting | What it is |
|---|---|
| `MONGO_URI` | The MongoDB address. Docker Compose sets it for you. |
| `GEMINI_API_KEY` | Your Gemini key |
| `GEMINI_MODEL` | The model for explanations, hints and chat, for example `gemini-3.5-flash-lite` |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL` | From your GitHub OAuth app |
| `JWT_SECRET` | At least 32 random characters |
| `CLIENT_URL` | The address of the website, where users go after sign-in |

<details>
<summary><b>Optional settings</b></summary>

| Setting | Default | What it does |
|---|---|---|
| `GITHUB_API_TOKEN` | none | A read-only token. GitHub then allows 5,000 requests an hour instead of 60. |
| `AI_DAILY_LIMIT` | 20 | AI uses a day for each user |
| `AI_SITE_DAILY_LIMIT` | 400 | AI uses a day for all users together |
| `EMBED_INDEX_DAILY_LIMIT` | 500 | Embedding requests a day that the worker can use to read projects |
| `MAX_STORED_CHUNKS` | 20000 | Code pieces to keep, about 245 MB. Above this, the least-used projects are removed. |
| `SEARCH_MODE` | vectors only | `hybrid` adds keyword search |
| `ATLAS_SEARCH` | off | `on` uses Atlas Vector Search |
| `USD_INR` | 85 | Only for the cost estimate in `server/scripts/usage.js` |

</details>

To put it on a server, see [deploy/README.md](deploy/README.md).

## Tests

| Tests | What they check | Number |
|---|---|---|
| `server/tests` | The API, AI limits, the job queue, search, the language check | 134 |
| `e2e/tests` | The real website and API in a browser, with a fake Gemini and a fake GitHub | 33 |
| `scripts/smoke-test.sh` | A running server: Docker or the live site | 17 |

The server and browser tests need MongoDB on `localhost:27017`, but no keys. The browser tests also need `npm install` in `client`, `server` and `e2e`.

```bash
cd server
npm test
```

```bash
cd e2e
npm test
```

The browser tests use Microsoft Edge. To use Chrome on a Mac or Linux, run `PW_CHANNEL=chrome npm test`. To take the pictures of this README again, run `npm run screenshots` in `e2e`.

GitHub Actions runs all of these tests on every pull request.

## Contribute

Bug reports, ideas and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Privacy

FirstPR keeps your GitHub username and avatar, your settings, your saved issues with their hints and chat, and a daily AI counter. Gemini gets the issue, parts of the public code and your questions, but not your name. On the free tier, Google can use this text to improve its products, so do not write anything private in a question. Vercel counts page visits without cookies. The full list is on the [privacy page](https://firstpr-peach.vercel.app/privacy).

## License

FirstPR is **source-available, not open source**. You can read the code and send pull requests. You cannot run your own public copy, publish it somewhere else, or sell it. See [LICENSE](LICENSE).
