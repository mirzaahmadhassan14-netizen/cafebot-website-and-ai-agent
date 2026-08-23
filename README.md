# CafeBot

Café web app: a customer-facing site paired with CafeBot, an AI chat assistant for menu questions and ordering, plus a staff dashboard for managing orders.

## Structure

- `frontend/` — index.html, styles.css, app.js (customer site + chat widget), staff.html, staff.js (staff dashboard)
- `backend/` — server code (Express + Gemini API)
- `data/` — menu, promotions, and order data
- `prompts/` — AI system prompt

## Setup

Requires Node.js.

1. Install dependencies:
   ```
   cd backend
   npm install
   ```
2. Copy `.env.example` to `.env` in the project root and fill in your own values:
   ```
   GEMINI_API_KEY=your-key-here
   PORT=3000
   ```
   Get a key from [Google AI Studio](https://aistudio.google.com/apikey).
3. Start the server:
   ```
   npm start
   ```
   Serves the customer site at `http://localhost:3000` and the staff dashboard at `http://localhost:3000/staff.html`.

## Notes

- Orders are stored in `data/orders.json` on the local filesystem — fine for development, but not persistent on serverless platforms like Vercel (see the comment above `loadOrders`/`writeOrders` in `backend/server.js`).
- Contact form submissions are stored the same way, in `data/contact-messages.json` — same persistence caveat applies.
- The staff dashboard has no authentication; don't expose it publicly as-is.
