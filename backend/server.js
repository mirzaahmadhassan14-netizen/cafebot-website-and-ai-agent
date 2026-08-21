const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const fs = require("fs");
const crypto = require("crypto");
const express = require("express");
const Anthropic = require("@anthropic-ai/sdk");

const app = express();
const PORT = process.env.PORT || 3000;
const MODEL = "claude-sonnet-5";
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
const fullSystemPrompt = `${systemPrompt}\n\n## Café Hours & Location (ground truth)\n\n${JSON.stringify(menuData.cafe, null, 2)}\n\n## Menu Items\n\nAlways call the getMenu tool to look up current items, prices, sizes, options, and allergens before answering any menu question. Never state an item or price from memory — only what getMenu returns is valid.\n\n## Adding to an Order\n\nWhen the customer wants to order something, make sure you know the size (if the item has more than one) and any options they want, then call addItemToCart right away — adding to the cart is not the same as finalizing the order, so no extra confirmation is needed to add an item once its size/options are known. Never guess a size or option the customer didn't state — if addItemToCart returns a size_required or invalid_options error, ask the customer and try again with what they say.\n\n## Active Promotions (only these may ever be applied; if empty, no promotions are currently running)\n\n${JSON.stringify(activePromotions, null, 2)}`;

const tools = [
  {
    name: "getMenu",
    description:
      "Get the café's current menu — only items that are active/available right now, with category, description, sizes, prices, options, and allergens.",
    input_schema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "addItemToCart",
    description:
      "Add one menu item to the customer's order. Only call this after size and any needed options have been confirmed with the customer — if the item has more than one size and none is given, this returns a size_required error instead of guessing.",
    input_schema: {
      type: "object",
      properties: {
        itemId: {
          type: "string",
          description: "The item's id, exactly as returned by getMenu.",
        },
        size: {
          type: "string",
          description:
            'The chosen size label (e.g. "Small", "Medium", "Large", "Regular"), required when the item offers more than one size.',
        },
        quantity: {
          type: "integer",
          minimum: 1,
          description: "How many of this item to add. Defaults to 1.",
        },
        options: {
          type: "array",
          items: { type: "string" },
          description: 'Selected options from the item\'s options list (e.g. "Oat milk"), if any.',
        },
      },
      required: ["itemId"],
      additionalProperties: false,
    },
  },
];

function findMenuItem(itemId) {
  return menuData.items.find((item) => item.id === itemId);
}

function addItemToCart(input, orderState) {
  const { itemId, quantity, size, options } = input || {};

  const item = findMenuItem(itemId);
  if (!item) {
    return { error: `No menu item with id "${itemId}". Call getMenu to see valid ids.` };
  }
  if (!item.available) {
    return { error: `${item.name} is currently unavailable and cannot be added to the order.` };
  }

  const qty = Number.isInteger(quantity) && quantity > 0 ? quantity : 1;

  const validSizeLabels = item.sizes.map((s) => s.label);
  let chosenSize = size;
  if (item.sizes.length > 1) {
    if (!chosenSize || !validSizeLabels.includes(chosenSize)) {
      return {
        error: "size_required",
        message: `${item.name} needs a size. Ask the customer to choose one of: ${validSizeLabels.join(", ")}.`,
        validSizes: validSizeLabels,
      };
    }
  } else {
    chosenSize = item.sizes[0].label;
  }
  const sizeEntry = item.sizes.find((s) => s.label === chosenSize);

  const chosenOptions = Array.isArray(options) ? options : [];
  const invalidOptions = chosenOptions.filter((opt) => !item.options.includes(opt));
  if (invalidOptions.length > 0) {
    return {
      error: "invalid_options",
      message: `${item.name} doesn't offer: ${invalidOptions.join(", ")}. Valid options are: ${
        item.options.length ? item.options.join(", ") : "none"
      }.`,
      validOptions: item.options,
    };
  }

  const cartLine = {
    itemId: item.id,
    name: item.name,
    size: chosenSize,
    quantity: qty,
    options: chosenOptions,
    unitPrice: sizeEntry.price,
  };

  orderState.items.push(cartLine);
  orderState.total = Number(
    orderState.items.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0).toFixed(2)
  );

  return { added: cartLine, orderItems: orderState.items, orderTotal: orderState.total };
}

function executeTool(name, input, orderState) {
  if (name === "getMenu") {
    const activeItems = menuData.items.filter((item) => item.available === true);
    return JSON.stringify(activeItems);
  }
  if (name === "addItemToCart") {
    return JSON.stringify(addItemToCart(input, orderState));
  }
  return JSON.stringify({ error: `Unknown tool: ${name}` });
}

const SESSION_COOKIE = "cafebot_session";
const orderSessions = new Map();

function createOrderState() {
  return {
    items: [], // { itemId, name, quantity, size, options: [], unitPrice }
    orderType: null, // "pickup" | "delivery"
    customer: { name: null, phone: null, email: null },
    discount: null, // promotion id applied to this order, or null
    total: 0,
    confirmed: false,
    status: "building", // "building" | "confirmed" | "cancelled"
  };
}

function parseCookies(header) {
  const cookies = {};
  if (!header) return cookies;
  header.split(";").forEach((pair) => {
    const idx = pair.indexOf("=");
    if (idx === -1) return;
    cookies[pair.slice(0, idx).trim()] = decodeURIComponent(pair.slice(idx + 1).trim());
  });
  return cookies;
}

function attachOrderSession(req, res, next) {
  const cookies = parseCookies(req.headers.cookie);
  let sessionId = cookies[SESSION_COOKIE];

  if (!sessionId || !orderSessions.has(sessionId)) {
    sessionId = crypto.randomUUID();
    orderSessions.set(sessionId, createOrderState());
    res.cookie(SESSION_COOKIE, sessionId, { httpOnly: true, sameSite: "lax" });
  }

  req.sessionId = sessionId;
  req.orderState = orderSessions.get(sessionId);
  next();
}

app.use(express.json());
app.use("/api", attachOrderSession);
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
  const workingMessages = [...history, userMessage];
  const MAX_TOOL_ITERATIONS = 5;

  try {
    let reply = "Sorry, I'm having trouble completing that request. Please try again.";

    for (let i = 0; i < MAX_TOOL_ITERATIONS; i++) {
      const completion = await anthropic.messages.create({
        model: MODEL,
        max_tokens: 1024,
        system: fullSystemPrompt,
        tools,
        messages: workingMessages,
      });

      if (completion.stop_reason !== "tool_use") {
        reply =
          completion.content
            .filter((block) => block.type === "text")
            .map((block) => block.text)
            .join("\n")
            .trim() || "Sorry, I didn't catch that — could you rephrase?";
        break;
      }

      workingMessages.push({ role: "assistant", content: completion.content });

      const toolResults = completion.content
        .filter((block) => block.type === "tool_use")
        .map((block) => ({
          type: "tool_result",
          tool_use_id: block.id,
          content: executeTool(block.name, block.input, req.orderState),
        }));

      workingMessages.push({ role: "user", content: toolResults });
    }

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
