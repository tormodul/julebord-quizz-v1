# Julebordquiz 2026 🎄

A phone quiz for the boys' julebord, **Sat 19 Dec 2026**. Spec-driven: [spec.md](spec.md) → [requirement.md](requirement.md) → [design.md](design.md) → [task.md](task.md).

- **Site:** https://tormodul.github.io/julebord-quizz-v1/ (`#/play` · `#/master` · `#/screen`), add `?api=test` for TEST
- **API:** LIVE `julebord-quiz-api.roforgull.workers.dev` · TEST `julebord-quiz-api-test.roforgull.workers.dev`
- 🔒 Questions, answers, clips and PINs are **never committed**: `private/`, `api/.secrets.local`, D1.

## Run locally (Node 22: `nvm use`)
```bash
cd api && npm install && npm run migrate:local && npm run dev       # API on :8787 (reads .dev.vars)
cd frontend && npm install && npm run dev                            # site on :5173 → local API
cd api && npm test                                                   # answer-matching tests
MASTER_PIN=… npm run simulate -- http://localhost:8787               # full simulation
```

## Deploy
- **Site:** push to `main` → Actions builds → `gh-pages`
- **API TEST:** `cd api && npm run migrate:test && npm run deploy:test`
- **API LIVE:** `cd api && npm run migrate:live && npm run deploy`
