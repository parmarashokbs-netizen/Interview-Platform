# AI Interview Platform

Students practise technical interviews with an AI interviewer that asks follow-up questions, gives hints and scores the answers.
Node.js 26, Express, Postgres (data and job queue), Redis (rate limits and cache), Gemini. The pages are plain HTML, CSS and JavaScript in `public/`, served by the same app, with no build step.

## Run it on your computer

You need Node.js 26 and Docker.

1. Copy `.env.example` to `.env`, and fill in `JWT_SECRET` (the file shows how).
2. Run these:

```powershell
npm install
docker compose up -d
npm run migrate
npm run seed
npm run dev
```

Then open http://localhost:3000.

Without `GEMINI_API_KEY` a fake AI answers, and without `BREVO_API_KEY` emails are printed in the terminal.

## Commands

| Command | Does |
| --- | --- |
| `npm test` | Runs every test. Needs Docker running |
| `npm run migrate` | Updates the database tables |
| `npm run seed` | Adds the starter questions. Safe to run again |
| `npm run eval` | Checks the real AI's scores and safety. Uses your Gemini quota |
| `npm run openapi` | Updates `docs/openapi.json` after you change a route |

## More

- [docs/deploy.md](docs/deploy.md): put it online for free, back it up, fix problems
- [docs/openapi.json](docs/openapi.json): every route, ready to import into Postman

The instructions that the live demo gives to the AI are not in this repository, because they would show how to trick the scoring.
Without them the app uses the short ones in `prompts.example.mjs`. To use your own, copy that file to `prompts.private.mjs`.
