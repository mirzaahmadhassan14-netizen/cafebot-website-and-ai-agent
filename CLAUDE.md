# CafeBot

## Purpose

CafeBot is a café web app: a customer-facing site paired with an AI agent (chatbot) that helps with things like answering menu questions, taking orders, or handling customer inquiries for the café.

## Architecture

- `frontend/` — static site: `index.html`, `styles.css`, `app.js`. No build step assumed unless later added.
- `backend/` — server code that powers the API and the AI agent logic (LLM calls, request handling, business logic).
- `data/` — data files the app reads from (e.g. menu items, config), not a database dump destination.
- `prompts/` — system/user prompt templates used by the AI agent, kept separate from backend code so they can be edited independently.
- `README.md` — human-facing project overview.

Frontend talks to backend over HTTP; backend talks to the LLM provider and reads from `data/` and `prompts/`.

## Coding Rules

- Keep the structure flat and minimal — don't add new top-level folders or frameworks unless the task requires it.
- No dead code, no placeholder/example code left behind "for reference."
- No comments explaining *what* code does; only comment non-obvious *why*.
- Don't build abstractions, config layers, or generalized utilities for a single current use case.
- Match existing style/conventions in a file before introducing new ones.

## Security Rules

- Never hardcode API keys, secrets, or credentials in any file — use environment variables.
- Never commit `.env` files or anything containing secrets.
- Validate and sanitize all user input on the backend before using it in prompts, queries, or responses.
- Don't log sensitive user data (payment info, personal details) to files or console.
- Treat all AI-agent prompt inputs from users as untrusted; don't let user input override system prompt instructions.

## Token-Saving Rules

- Read only the files relevant to the current task, not the whole tree.
- Prefer targeted edits over rewriting whole files.
- Don't re-read a file immediately after editing it to "confirm" the change.
- Keep responses and generated code concise — no filler, no repeated explanations.

## Scope Rule

- Only modify the files needed for the current task. Do not touch unrelated files, folders, or the README as a side effect of an unrelated change.
