const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const fs = require("fs");
const express = require("express");
const Anthropic = require("@anthropic-ai/sdk");

const app = express();
const PORT = process.env.PORT || 3000;
const MODEL = "claude-opus-5";
const MAX_MESSAGE_LENGTH = 2000;
const MAX_HISTORY_MESSAGES = 20;

if (!process.env.ANTHROPIC_API_KEY) {
  console.error("ANTHROPIC_API_KEY is not set. Add it to your .env file.");
}

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const systemPrompt = fs.readFileSync(
  path.join(__dirname, "..", "prompts", "system-prompt.md"),
  "utf8"
);
const menuData = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "data", "menu.json"), "utf8")
);
const promotionsData = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "data", "promotions.json"), "utf8")
);
const activePromotions = promotionsData.promotions.filter((promo) => promo.active === true);
const fullSystemPrompt = `${systemPrompt}\n\n## Café Data (menu, hours, location)\n\n${JSON.stringify(menuData, null, 2)}\n\n## Active Promotions (only these may ever be applied; if empty, no promotions are currently running)\n\n${JSON.stringify(activePromotions, null, 2)}`;

app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "frontend")));

function sanitizeHistory(conversationHistory) {
  if (!Array.isArray(conversationHistory)) return [];
  return conversationHistory
    .filter(
      (entry) =>
        entry &&
        (entry.role === "user" || entry.role === "assistant") &&
        typeof entry.content === "string"
    )
    .slice(-MAX_HISTORY_MESSAGES)
    .map((entry) => ({
      role: entry.role,
      content: entry.content.slice(0, MAX_MESSAGE_LENGTH),
    }));
}

app.post("/api/chat", async (req, res) => {
  const { message, conversationHistory } = req.body || {};

  if (typeof message !== "string" || message.trim() === "") {
    return res.status(400).json({ error: "message is required" });
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    return res
      .status(400)
      .json({ error: `message must be under ${MAX_MESSAGE_LENGTH} characters` });
  }

  const history = sanitizeHistory(conversationHistory);
  const userMessage = { role: "user", content: message.trim() };

  try {
    const completion = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 500,
      system: fullSystemPrompt,
      messages: [...history, userMessage],
    });

    const reply =
      completion.content
        .filter((block) => block.type === "text")
        .map((block) => block.text)
        .join("\n")
        .trim() || "Sorry, I didn't catch that — could you rephrase?";

    res.json({
      reply,
      conversationHistory: [
        ...history,
        userMessage,
        { role: "assistant", content: reply },
      ],
    });
  } catch (err) {
    console.error("CafeBot API error:", err.message);
    res.status(502).json({
      reply: "Sorry, I'm having trouble connecting right now. Please try again in a moment.",
      conversationHistory: [...history, userMessage],
    });
  }
});

app.listen(PORT, () => {
  console.log(`CafeBot server running on http://localhost:${PORT}`);
});
