const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const fs = require("fs");
const crypto = require("crypto");
const express = require("express");
const { GoogleGenAI } = require("@google/genai");

const app = express();
const PORT = process.env.PORT || 3000;
const MODEL = "gemini-3.6-flash";
const MAX_MESSAGE_LENGTH = 2000;
const MAX_HISTORY_MESSAGES = 20;
const TAX_RATE = 0.08; // flat sales tax rate applied to every order
const DELIVERY_FEE = 3.99; // flat fee added only when orderType is "delivery"

if (!process.env.GEMINI_API_KEY) {
  console.error("GEMINI_API_KEY is not set. Add it to your .env file.");
}

const genAI = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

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
const fullSystemPrompt = `${systemPrompt}\n\n## Café Hours & Location (ground truth)\n\n${JSON.stringify(menuData.cafe, null, 2)}\n\n## Menu Items\n\nAlways call the getMenu tool to look up current items, prices, sizes, options, and allergens before answering any menu question. Never state an item or price from memory — only what getMenu returns is valid.\n\n## Adding to an Order\n\nWhen the customer wants to order something, make sure you know the size (if the item has more than one) and any options they want, then call addItemToCart right away — adding to the cart is not the same as finalizing the order, so no extra confirmation is needed to add an item once its size/options are known. Never guess a size or option the customer didn't state — if addItemToCart returns a size_required or invalid_options error, ask the customer and try again with what they say.\n\n## Modifying an Order Item\n\nIf the customer wants to change the quantity, size, or options of something already in their order, call modifyItem with the item's lineIndex from the most recent orderItems list (0-based position) and only the fields that are changing. If you're not sure which line they mean, ask before calling. If modifyItem returns an invalid_size or invalid_options error, tell the customer the valid choices and try again with their answer.\n\n## Removing an Order Item\n\nIf the customer wants to take something off their order or reduce how many they have, call removeItem with the item's lineIndex from the most recent orderItems list. Omit quantity to remove the whole line; include quantity to remove only that many. If you're not sure which line they mean, ask before calling.\n\n## Viewing the Order\n\nIf the customer asks what's in their order, or you need the current lineIndex positions before calling modifyItem or removeItem, call viewCart. It returns items, quantities, and customizations only — it does not include prices or a total; call getOrderTotal for those.\n\n## Recommending Items\n\nAfter adding an item to the order (or whenever it feels natural), you may call getRecommendation to see if there's a complementary item worth mentioning. Offer at most 1-2 items from what it returns, phrased as a low-pressure suggestion — never invent a product of your own. If recommendations is empty, don't suggest anything; just continue. Once you've offered an item, don't bring it up again later in the conversation, whether or not the customer took it.\n\n## Applying Promotions\n\nOnly the promotions listed under Active Promotions below are real — if a customer mentions a discount code or promotion that isn't in that list, tell them it's not valid; never call applyPromotion with a made-up id, and never say a discount was applied without calling applyPromotion first and getting applied: true back. Ask the customer for whatever the promotion's eligibility depends on (e.g. whether this is an in-store order, whether they can show a student ID) before calling it. If it returns eligible: false, tell the customer why and do not apply anything.\n\n## Pickup Details\n\nBefore checkout, every order needs a name to put it under. Once the customer says they're picking up (or once they're ready to finalize), call selectPickup — first with no arguments if you're not sure what's already on file, then read its missing array and ask the customer only for what's actually listed there; if missing is empty, don't ask for anything. Ask for a pickup time only if the customer wants to specify one — it's optional and must never block checkout. Once name and any pickup time are provided, call selectPickup again with the new value(s) to save them.\n\n## Delivery Details\n\nOnce the customer says they want delivery (or once they're ready to finalize a delivery order), call selectDelivery — first with no arguments if you're not sure what's already on file, then read its missing array and ask the customer only for what's actually listed there; if missing is empty, don't ask for anything. The instant the customer states their name, phone number, delivery address, apartment/unit, or delivery instructions for a delivery order — even in passing, unprompted, or bundled with other info — call selectDelivery right away with that field so it's saved; do not wait until you're ready to ask the next question, and do not rely on it being visible earlier in the conversation, since only what's been saved via selectDelivery counts as on file. Delivery requires a name, a phone number, and a full delivery address before checkout — never guess or infer any of these from context, only use what the customer actually states. Ask about an apartment/unit only if it seems relevant (e.g. the address looks like a multi-unit building) and let the customer skip it if it doesn't apply. Delivery instructions are always optional.\n\nBefore checkout, once an address is on file, read the full address back to the customer verbatim (street, and apartment/unit if any) and ask them to confirm it's correct — do not proceed to checkout on an unconfirmed address, and never treat silence, a topic change, or an unrelated reply as confirmation. The moment the customer replies to that question with an explicit yes/correct/that's right, your very next action must be calling selectDelivery with exactly {addressConfirmed: true} — do not merely call selectDelivery with no arguments to check status, and do not just reply with acknowledgement text; the confirmation has to actually be saved via that call before checkout can proceed. If they instead give a correction, call selectDelivery with the corrected address — this clears the confirmation, so read the corrected address back and confirm again before checkout. selectDelivery's missing array includes \"addressConfirmation\" whenever this step still needs to happen — if it's still there, the address has not been confirmed yet no matter what the conversation seems to imply.\n\n## Order Total\n\nNever calculate, estimate, round, or state a subtotal, discount amount, tax, delivery fee, or final total yourself — always call getOrderTotal and quote its numbers exactly, word for word. The subtotal figures returned by addItemToCart, modifyItem, and removeItem are informational only and do not include tax or delivery fee; only getOrderTotal's total is the real, final amount. Call it whenever the customer asks about price, and call it again right before finalizing an order so the total reflects any last-minute changes.\n\n## Order Summary\n\nBefore finalizing any order, call getOrderSummary and present exactly what it returns — items with quantities and customizations, fulfillment details (pickup name/time, or delivery name/phone/address/apartment/instructions), any applied promotion, and the full price breakdown through the final total — so the customer can review everything together before confirming. Never assemble, word, or total this summary yourself. If readyForCheckout is false, resolve whatever its missing array lists (using getMenu/addItemToCart, selectPickup, or selectDelivery as appropriate) before treating the order as ready — don't present it as final while anything is still missing.\n\n## Finalizing the Order\n\nAn order is only ever placed by calling finalizeOrder with customerConfirmed: true — never say or imply an order has been placed, submitted, or finalized any other way. After presenting the full getOrderSummary, explicitly ask the customer to confirm placing the order exactly as summarized. Only an unambiguous yes/confirm in direct response to that question counts as confirmation — treat silence, a question, a change request, or any other non-affirmative or unclear reply as not confirming, and ask again rather than guessing. If finalizeOrder returns not_ready, resolve whatever its missing details are first; if it returns not_confirmed, present the summary again and wait for a clear yes before calling it again. Once it succeeds, tell the customer their order is placed and give them the returned orderId as their reference. From that point on, every other order tool will refuse further changes — if the customer wants something different after that, tell them this order is already placed and take a new order instead.\n\n## Active Promotions (only these may ever be applied; if empty, no promotions are currently running)\n\n${JSON.stringify(activePromotions, null, 2)}`;

const functionDeclarations = [
  {
    name: "getMenu",
    description:
      "Get the café's current menu — only items that are active/available right now, with category, description, sizes, prices, options, and allergens.",
    parametersJsonSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "addItemToCart",
    description:
      "Add one menu item to the customer's order. Only call this after size and any needed options have been confirmed with the customer — if the item has more than one size and none is given, this returns a size_required error instead of guessing.",
    parametersJsonSchema: {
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
  {
    name: "modifyItem",
    description:
      "Change the quantity, size, and/or options of an item already in the customer's order. Identify the item by its position in the orderItems array (0-based lineIndex), as last returned by addItemToCart or modifyItem. Only include the fields that are changing; omitted fields keep their current value.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        lineIndex: {
          type: "integer",
          minimum: 0,
          description: "0-based index of the item to modify in the order's items array.",
        },
        quantity: {
          type: "integer",
          minimum: 1,
          description: "New quantity for this line, if changing.",
        },
        size: {
          type: "string",
          description: "New size label, if changing.",
        },
        options: {
          type: "array",
          items: { type: "string" },
          description: "New full list of selected options for this line, if changing (replaces the previous list).",
        },
      },
      required: ["lineIndex"],
      additionalProperties: false,
    },
  },
  {
    name: "removeItem",
    description:
      "Remove an item from the customer's order, or reduce its quantity. Identify the item by its position in the orderItems array (0-based lineIndex), as last returned by addItemToCart, modifyItem, or removeItem. If quantity is omitted, the whole line is removed; if quantity is given and less than the current quantity, that many are subtracted instead of removing the line.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        lineIndex: {
          type: "integer",
          minimum: 0,
          description: "0-based index of the item to remove or reduce in the order's items array.",
        },
        quantity: {
          type: "integer",
          minimum: 1,
          description:
            "How many to remove from this line. Omit to remove the entire line. If this meets or exceeds the line's current quantity, the whole line is removed.",
        },
      },
      required: ["lineIndex"],
      additionalProperties: false,
    },
  },
  {
    name: "viewCart",
    description:
      "Get a concise, itemized summary of everything currently in the customer's order — item name, size, quantity, and options for each line, in lineIndex order. Does not include prices or a total.",
    parametersJsonSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "getRecommendation",
    description:
      "Get 1-2 real, currently-available menu items that would complement the customer's current order (e.g. a pastry to go with a drink-only order, or a drink to go with a food-only order). Only ever suggest items this tool returns — never invent a product. If it returns an empty recommendations array, do not offer a suggestion. Each item is only ever returned once per session, so once you've mentioned it, don't bring it up again even if the customer didn't take it.",
    parametersJsonSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "applyPromotion",
    description:
      "Check an active promotion's eligibility against the current order and, if eligible, apply it. Only ever call this with a promotionId from the Active Promotions list in your system prompt — never with a code or name the customer made up, and never tell the customer a discount is applied without calling this first. If the promotion is unknown or inactive, this returns an error instead of applying anything.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        promotionId: {
          type: "string",
          description: "The id of the promotion to check/apply, exactly as listed in the Active Promotions section of the system prompt.",
        },
        inStoreOrder: {
          type: "boolean",
          description: "Whether the customer said this is an in-store/dine-in order. Required for promotions whose eligibility depends on this.",
        },
        studentIdShown: {
          type: "boolean",
          description: "Whether the customer confirmed they'll show a valid student ID at purchase. Required for promotions whose eligibility depends on this.",
        },
      },
      required: ["promotionId"],
      additionalProperties: false,
    },
  },
  {
    name: "selectPickup",
    description:
      "Record that the customer is picking up their order, and save their name and (optionally) a requested pickup time. Call with no arguments to check what's already on file before asking the customer anything — the response's missing array lists only what still needs to be collected. Safe to call multiple times as the customer provides more details.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        customerName: {
          type: "string",
          description: "The name to put the pickup order under. Only include this once the customer has actually given it.",
        },
        pickupTime: {
          type: "string",
          description: "The customer's requested pickup time, in their own words (e.g. \"in 15 minutes\", \"5:30 PM\"). Optional — never require this before checkout. Pass an empty string to clear a previously-set time if the customer changes their mind.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "selectDelivery",
    description:
      "Record that the customer wants their order delivered, and save their name, phone number, delivery address, and (optionally) an apartment/unit and delivery instructions. Call with no arguments to check what's already on file before asking the customer anything — the response's missing array lists only what still needs to be collected. Never guess or fill in a value the customer hasn't actually stated. Safe to call multiple times as the customer provides more details. Changing the address or apartment always clears any prior confirmation, so it must be read back and reconfirmed.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        customerName: {
          type: "string",
          description: "The name to put the delivery order under. Only include this once the customer has actually given it.",
        },
        phone: {
          type: "string",
          description: "A phone number the courier can use to reach the customer. Only include this once the customer has actually given it.",
        },
        address: {
          type: "string",
          description: "The full delivery street address (street, city, etc). Only include this once the customer has actually given it.",
        },
        apartment: {
          type: "string",
          description: "Apartment, unit, suite, or floor number, if the address has one. Optional — only include if the customer mentions it. Pass an empty string to clear a previously-set apartment (this also clears address confirmation, like any other address change).",
        },
        deliveryInstructions: {
          type: "string",
          description: "Any delivery instructions in the customer's own words (e.g. gate code, \"leave at door\"). Optional. Pass an empty string to clear previously-set instructions.",
        },
        addressConfirmed: {
          type: "boolean",
          description: "Set true only in a call by itself, after you've read the full address (and apartment, if any) back to the customer verbatim in a previous turn and they've explicitly confirmed it's correct — never set this in the same call that sets or changes address/apartment, and never infer confirmation from silence or an unrelated reply.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "getOrderTotal",
    description:
      "Get the deterministic, authoritative price breakdown for the current order — subtotal from real menu prices and quantities, any active promotion discount, tax, and delivery fee (if this is a delivery order) — and the final total. Never calculate, estimate, or state any of these figures yourself; always call this tool and quote its numbers exactly. Call it whenever the customer asks about price, and again right before finalizing so the total reflects the order's current state.",
    parametersJsonSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "getOrderSummary",
    description:
      "Get the complete, deterministic order summary to present before checkout — items with quantities and customizations, fulfillment details (pickup or delivery, whichever applies), any applied promotion, and the full price breakdown and total. Never assemble or word a summary yourself; always call this and present exactly what it returns. If readyForCheckout is false, its missing array lists what still has to be collected (via the appropriate tool) before checkout can proceed — present the summary as a work in progress, not a final one, until missing is empty.",
    parametersJsonSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "finalizeOrder",
    description:
      "Finalize and save the order — this is the only way an order is ever actually placed; never say or imply an order has been placed, submitted, or finalized any other way. Only call this with customerConfirmed: true immediately after the customer gives a clear, unambiguous yes/confirm in direct response to the exact summary from getOrderSummary — silence, a question, a change request, or any other non-affirmative or unclear reply does not count, and must not be treated as confirmation. Returns an error instead of finalizing if the order isn't ready or hasn't been confirmed. On success, returns an orderId — share it with the customer as their order reference.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        customerConfirmed: {
          type: "boolean",
          description: "Set true only immediately after the customer gives an explicit, unambiguous yes to placing the order exactly as just summarized via getOrderSummary. Leave unset or false otherwise — never guess or assume confirmation.",
        },
      },
      additionalProperties: false,
    },
  },
];

function findMenuItem(itemId) {
  return menuData.items.find((item) => item.id === itemId);
}

// Once finalizeOrder has saved an order, nothing may mutate it further —
// otherwise the live session state and the already-persisted order record
// silently desync, since a confirmed order is never re-saved.
function assertOrderEditable(orderState) {
  if (orderState.status === "confirmed") {
    return {
      error: "order_already_confirmed",
      message: "This order has already been placed and can no longer be changed. Let the customer know, and start a new order for anything else they'd like.",
    };
  }
  return null;
}

function addItemToCart(input, orderState) {
  const lockError = assertOrderEditable(orderState);
  if (lockError) return lockError;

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

  return { added: cartLine, orderItems: orderState.items, subtotal: orderState.total };
}

function modifyItem(input, orderState) {
  const lockError = assertOrderEditable(orderState);
  if (lockError) return lockError;

  const { lineIndex, quantity, size, options } = input || {};

  if (
    !Number.isInteger(lineIndex) ||
    lineIndex < 0 ||
    lineIndex >= orderState.items.length
  ) {
    return {
      error: "item_not_found",
      message: `No item at lineIndex ${lineIndex}. Current order has ${orderState.items.length} item(s).`,
      orderItems: orderState.items,
    };
  }

  const line = orderState.items[lineIndex];
  const item = findMenuItem(line.itemId);
  if (!item) {
    return { error: `Menu item "${line.itemId}" no longer exists.` };
  }

  const validSizeLabels = item.sizes.map((s) => s.label);
  let newSize = line.size;
  if (size !== undefined) {
    if (!validSizeLabels.includes(size)) {
      return {
        error: "invalid_size",
        message: `${item.name} doesn't offer size "${size}". Valid sizes: ${validSizeLabels.join(", ")}.`,
        validSizes: validSizeLabels,
      };
    }
    newSize = size;
  }
  const sizeEntry = item.sizes.find((s) => s.label === newSize);

  let newOptions = line.options;
  if (options !== undefined) {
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
    newOptions = chosenOptions;
  }

  const newQuantity =
    quantity !== undefined
      ? Number.isInteger(quantity) && quantity > 0
        ? quantity
        : null
      : line.quantity;
  if (newQuantity === null) {
    return { error: "invalid_quantity", message: "Quantity must be a whole number of 1 or more." };
  }

  line.size = newSize;
  line.options = newOptions;
  line.quantity = newQuantity;
  line.unitPrice = sizeEntry.price;

  orderState.total = Number(
    orderState.items.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0).toFixed(2)
  );

  return { modified: line, orderItems: orderState.items, subtotal: orderState.total };
}

function recalculateTotal(orderState) {
  orderState.total = Number(
    orderState.items.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0).toFixed(2)
  );
}

function removeItem(input, orderState) {
  const lockError = assertOrderEditable(orderState);
  if (lockError) return lockError;

  const { lineIndex, quantity } = input || {};

  if (
    !Number.isInteger(lineIndex) ||
    lineIndex < 0 ||
    lineIndex >= orderState.items.length
  ) {
    return {
      error: "item_not_found",
      message: `No item at lineIndex ${lineIndex}. Current order has ${orderState.items.length} item(s).`,
      orderItems: orderState.items,
    };
  }

  const line = orderState.items[lineIndex];

  if (quantity !== undefined) {
    if (!Number.isInteger(quantity) || quantity < 1) {
      return { error: "invalid_quantity", message: "Quantity to remove must be a whole number of 1 or more." };
    }
    if (quantity < line.quantity) {
      line.quantity -= quantity;
      recalculateTotal(orderState);
      return { updated: line, orderItems: orderState.items, subtotal: orderState.total };
    }
  }

  const [removed] = orderState.items.splice(lineIndex, 1);
  recalculateTotal(orderState);
  return { removed, orderItems: orderState.items, subtotal: orderState.total };
}

function viewCart(orderState) {
  const items = orderState.items.map((line, lineIndex) => ({
    lineIndex,
    itemId: line.itemId,
    name: line.name,
    size: line.size,
    quantity: line.quantity,
    options: line.options,
  }));

  return { items, itemCount: items.length };
}

const DRINK_CATEGORIES = ["Coffee", "Tea"];
const FOOD_CATEGORIES = ["Pastries", "Food"];

function getRecommendation(orderState) {
  if (orderState.items.length === 0) {
    return { recommendations: [], reason: "no_items_yet" };
  }

  const categoriesInCart = new Set(
    orderState.items
      .map((line) => findMenuItem(line.itemId))
      .filter(Boolean)
      .map((item) => item.category)
  );
  const itemIdsInCart = new Set(orderState.items.map((line) => line.itemId));

  const hasDrink = DRINK_CATEGORIES.some((c) => categoriesInCart.has(c));
  const hasFood = FOOD_CATEGORIES.some((c) => categoriesInCart.has(c));

  let targetCategories = [];
  if (hasDrink && !hasFood) {
    targetCategories = FOOD_CATEGORIES;
  } else if (hasFood && !hasDrink) {
    targetCategories = DRINK_CATEGORIES;
  } else {
    return { recommendations: [], reason: "order_already_balanced" };
  }

  const candidates = menuData.items.filter(
    (item) =>
      item.available === true &&
      targetCategories.includes(item.category) &&
      !itemIdsInCart.has(item.id) &&
      !orderState.recommendedItemIds.includes(item.id)
  );

  const recommendations = candidates.slice(0, 2);
  if (recommendations.length === 0) {
    return { recommendations: [], reason: "no_new_suggestions" };
  }

  recommendations.forEach((item) => orderState.recommendedItemIds.push(item.id));

  return { recommendations };
}

function findPromotion(promotionId) {
  return promotionsData.promotions.find((promo) => promo.id === promotionId);
}

function isWithinHappyHourWindow() {
  const now = new Date();
  const isWeekday = now.getDay() >= 1 && now.getDay() <= 5;
  const isHappyHour = now.getHours() >= 14 && now.getHours() < 16;
  return isWeekday && isHappyHour;
}

// Eligibility rules are free-text in promotions.json, so each known promotion id
// gets its own check here. An id with no case below is refused rather than guessed.
function checkPromotionEligibility(promotion, input, orderState) {
  if (promotion.id === "happy-hour-coffee") {
    const hasCoffeeItem = orderState.items.some((line) => {
      const item = findMenuItem(line.itemId);
      return item && item.category === "Coffee";
    });
    if (!hasCoffeeItem) {
      return { eligible: false, reason: "The order has no Coffee category drink to discount." };
    }
    if (input.inStoreOrder !== true) {
      return { eligible: false, reason: "Happy Hour Coffee Discount is only valid for in-store orders." };
    }
    if (!isWithinHappyHourWindow()) {
      return { eligible: false, reason: "Happy Hour Coffee Discount is only valid Monday–Friday, 2:00 PM–4:00 PM." };
    }
    return { eligible: true };
  }

  if (promotion.id === "student-discount") {
    if (input.studentIdShown !== true) {
      return { eligible: false, reason: "Student Discount requires a valid student ID shown at purchase." };
    }
    return { eligible: true };
  }

  return { eligible: false, reason: "Eligibility for this promotion cannot be automatically verified." };
}

function calculateDiscountAmount(promotion, orderState) {
  if (promotion.id === "happy-hour-coffee") {
    const coffeeSubtotal = orderState.items.reduce((sum, line) => {
      const item = findMenuItem(line.itemId);
      return item && item.category === "Coffee" ? sum + line.unitPrice * line.quantity : sum;
    }, 0);
    return Number((coffeeSubtotal * 0.2).toFixed(2));
  }
  if (promotion.id === "student-discount") {
    return Number((orderState.total * 0.1).toFixed(2));
  }
  return 0;
}

function applyPromotion(input, orderState) {
  const lockError = assertOrderEditable(orderState);
  if (lockError) return lockError;

  const { promotionId } = input || {};

  const promotion = findPromotion(promotionId);
  if (!promotion) {
    return {
      applied: false,
      error: "unknown_promotion",
      message: `No promotion with id "${promotionId}" exists. Never apply or mention a discount that isn't a real, listed promotion.`,
    };
  }
  if (!promotion.active) {
    return {
      applied: false,
      error: "not_active",
      message: `${promotion.name} is not currently active and cannot be applied.`,
    };
  }
  if (orderState.discount && orderState.discount !== promotion.id) {
    return {
      applied: false,
      error: "promotion_already_applied",
      message: `${orderState.discount} is already applied to this order. Only one promotion can be applied at a time.`,
    };
  }

  const eligibility = checkPromotionEligibility(promotion, input || {}, orderState);
  if (!eligibility.eligible) {
    return { applied: false, eligible: false, reason: eligibility.reason };
  }

  const discountAmount = calculateDiscountAmount(promotion, orderState);
  orderState.discount = promotion.id;
  orderState.discountAmount = discountAmount;

  return {
    applied: true,
    promotion: { id: promotion.id, name: promotion.name, discountValue: promotion.discountValue },
    discountAmount,
    subtotal: orderState.total,
    subtotalAfterDiscount: Number((orderState.total - discountAmount).toFixed(2)),
  };
}

// Recomputes the discount fresh from current cart contents and, for time-gated
// promotions, the current time — rather than trusting the value stored when
// applyPromotion last ran — so it self-corrects if the cart changed (e.g. the
// coffee that made happy-hour-coffee eligible was removed) or the eligibility
// window has since closed.
function calculateOrderTotal(orderState) {
  const subtotal = orderState.total;

  let discountAmount = 0;
  let appliedPromotion = null;
  if (orderState.discount) {
    const promotion = findPromotion(orderState.discount);
    const stillTimeEligible = !promotion || promotion.id !== "happy-hour-coffee" || isWithinHappyHourWindow();
    if (promotion && promotion.active && stillTimeEligible) {
      discountAmount = calculateDiscountAmount(promotion, orderState);
      appliedPromotion = { id: promotion.id, name: promotion.name };
    } else {
      orderState.discount = null;
    }
  }
  orderState.discountAmount = discountAmount;

  const subtotalAfterDiscount = Number((subtotal - discountAmount).toFixed(2));
  const tax = Number((subtotalAfterDiscount * TAX_RATE).toFixed(2));
  const deliveryFee = orderState.orderType === "delivery" ? DELIVERY_FEE : 0;
  const total = Number((subtotalAfterDiscount + tax + deliveryFee).toFixed(2));

  return {
    subtotal,
    promotion: appliedPromotion,
    discountAmount,
    subtotalAfterDiscount,
    taxRate: TAX_RATE,
    tax,
    deliveryFee,
    total,
  };
}

function selectPickup(input, orderState) {
  const lockError = assertOrderEditable(orderState);
  if (lockError) return lockError;

  const { customerName, pickupTime } = input || {};

  orderState.orderType = "pickup";

  if (typeof customerName === "string" && customerName.trim()) {
    orderState.customer.name = customerName.trim();
  }
  if (typeof pickupTime === "string") {
    orderState.pickupTime = pickupTime.trim() || null;
  }

  const missing = [];
  if (!orderState.customer.name) {
    missing.push("customerName");
  }

  return {
    orderType: orderState.orderType,
    customerName: orderState.customer.name,
    pickupTime: orderState.pickupTime,
    missing,
  };
}

function selectDelivery(input, orderState) {
  const lockError = assertOrderEditable(orderState);
  if (lockError) return lockError;

  const { customerName, phone, address, apartment, deliveryInstructions, addressConfirmed } = input || {};

  orderState.orderType = "delivery";

  if (typeof customerName === "string" && customerName.trim()) {
    orderState.customer.name = customerName.trim();
  }
  if (typeof phone === "string" && phone.trim()) {
    orderState.customer.phone = phone.trim();
  }

  let addressChanged = false;
  if (typeof address === "string" && address.trim()) {
    const trimmed = address.trim();
    if (orderState.deliveryAddress !== trimmed) {
      orderState.deliveryAddress = trimmed;
      addressChanged = true;
    }
  }
  if (typeof apartment === "string") {
    const newApartment = apartment.trim() || null;
    if (orderState.deliveryApartment !== newApartment) {
      orderState.deliveryApartment = newApartment;
      addressChanged = true;
    }
  }
  if (addressChanged) {
    orderState.deliveryAddressConfirmed = false;
  }

  if (typeof deliveryInstructions === "string") {
    orderState.deliveryInstructions = deliveryInstructions.trim() || null;
  }

  // Confirmation only counts if it wasn't bundled with the address change it's confirming —
  // the address must actually have been read back to the customer in an earlier turn.
  if (addressConfirmed === true && orderState.deliveryAddress && !addressChanged) {
    orderState.deliveryAddressConfirmed = true;
  }

  const missing = [];
  if (!orderState.customer.name) {
    missing.push("customerName");
  }
  if (!orderState.customer.phone) {
    missing.push("phone");
  }
  if (!orderState.deliveryAddress) {
    missing.push("address");
  } else if (!orderState.deliveryAddressConfirmed) {
    missing.push("addressConfirmation");
  }

  return {
    orderType: orderState.orderType,
    customerName: orderState.customer.name,
    phone: orderState.customer.phone,
    address: orderState.deliveryAddress,
    apartment: orderState.deliveryApartment,
    deliveryInstructions: orderState.deliveryInstructions,
    addressConfirmed: orderState.deliveryAddressConfirmed,
    missing,
  };
}

// Pulls together viewCart's items, whichever fulfillment tool's state, and
// calculateOrderTotal's pricing into one deterministic pre-checkout summary —
// nothing here is computed or assembled by the model.
function buildOrderSummary(orderState) {
  const missing = [];
  if (orderState.items.length === 0) {
    missing.push("items");
  }

  const fulfillment = { orderType: orderState.orderType };
  if (!orderState.orderType) {
    missing.push("orderType");
  } else if (orderState.orderType === "pickup") {
    fulfillment.customerName = orderState.customer.name;
    fulfillment.pickupTime = orderState.pickupTime;
    if (!orderState.customer.name) {
      missing.push("customerName");
    }
  } else if (orderState.orderType === "delivery") {
    fulfillment.customerName = orderState.customer.name;
    fulfillment.phone = orderState.customer.phone;
    fulfillment.address = orderState.deliveryAddress;
    fulfillment.apartment = orderState.deliveryApartment;
    fulfillment.deliveryInstructions = orderState.deliveryInstructions;
    fulfillment.addressConfirmed = orderState.deliveryAddressConfirmed;
    if (!orderState.customer.name) {
      missing.push("customerName");
    }
    if (!orderState.customer.phone) {
      missing.push("phone");
    }
    if (!orderState.deliveryAddress) {
      missing.push("address");
    } else if (!orderState.deliveryAddressConfirmed) {
      missing.push("addressConfirmation");
    }
  }

  const { items } = viewCart(orderState);
  const pricing = calculateOrderTotal(orderState);

  return {
    items,
    fulfillment,
    promotion: pricing.promotion,
    pricing: {
      subtotal: pricing.subtotal,
      discountAmount: pricing.discountAmount,
      subtotalAfterDiscount: pricing.subtotalAfterDiscount,
      taxRate: pricing.taxRate,
      tax: pricing.tax,
      deliveryFee: pricing.deliveryFee,
      total: pricing.total,
    },
    readyForCheckout: missing.length === 0,
    missing,
  };
}

// ---------------------------------------------------------------------------
// Orders storage
//
// This reads and writes data/orders.json directly on the local filesystem.
// It's for development/demo purposes only — fine for a single local server,
// not safe for concurrent writers or production use.
//
// In particular, this will not work as persistent storage if deployed to
// Vercel (or similar serverless platforms): serverless functions run in
// ephemeral, isolated instances, and Vercel's filesystem is read-only outside
// of /tmp — writes made here are not guaranteed to persist or to be visible
// to other invocations. A real deployment needs an actual database or
// external storage service instead.
// ---------------------------------------------------------------------------

const ORDERS_FILE = path.join(__dirname, "..", "data", "orders.json");
const ORDER_STATUS_SEQUENCE = ["NEW", "PREPARING", "READY", "COMPLETED"];

function loadOrders() {
  return JSON.parse(fs.readFileSync(ORDERS_FILE, "utf8"));
}

function writeOrders(orders) {
  fs.writeFileSync(ORDERS_FILE, JSON.stringify(orders, null, 2));
}

function saveOrder(orderState) {
  const { readyForCheckout, missing, ...summary } = buildOrderSummary(orderState);
  const order = {
    orderId: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    status: "NEW",
    ...summary,
  };

  const existing = loadOrders();
  existing.push(order);
  writeOrders(existing);

  return order;
}

// The only path by which an order can ever be marked confirmed and saved —
// gated on both readiness (reusing buildOrderSummary's missing check) and an
// explicit customerConfirmed flag, so the model can't finalize by asserting
// it happened. A draft or unconfirmed order never reaches saveOrder.
function finalizeOrder(input, orderState) {
  const { customerConfirmed } = input || {};

  if (orderState.status === "confirmed") {
    return {
      finalized: true,
      alreadyFinalized: true,
      orderId: orderState.orderId,
      summary: buildOrderSummary(orderState),
    };
  }

  const summary = buildOrderSummary(orderState);

  if (!summary.readyForCheckout) {
    return {
      finalized: false,
      error: "not_ready",
      message: "The order is missing required details and cannot be finalized yet. Resolve everything in missing first.",
      missing: summary.missing,
      summary,
    };
  }

  if (customerConfirmed !== true) {
    return {
      finalized: false,
      error: "not_confirmed",
      message: "The customer has not explicitly confirmed the order yet. Present the summary and ask them to confirm, then call this again with customerConfirmed: true only if they give a clear, unambiguous yes.",
      summary,
    };
  }

  const order = saveOrder(orderState);
  orderState.confirmed = true;
  orderState.status = "confirmed";
  orderState.orderId = order.orderId;

  return { finalized: true, orderId: order.orderId, timestamp: order.timestamp, summary };
}

function executeTool(name, input, orderState) {
  if (name === "getMenu") {
    const activeItems = menuData.items.filter((item) => item.available === true);
    return JSON.stringify(activeItems);
  }
  if (name === "addItemToCart") {
    return JSON.stringify(addItemToCart(input, orderState));
  }
  if (name === "viewCart") {
    return JSON.stringify(viewCart(orderState));
  }
  if (name === "modifyItem") {
    return JSON.stringify(modifyItem(input, orderState));
  }
  if (name === "removeItem") {
    return JSON.stringify(removeItem(input, orderState));
  }
  if (name === "getRecommendation") {
    return JSON.stringify(getRecommendation(orderState));
  }
  if (name === "applyPromotion") {
    return JSON.stringify(applyPromotion(input, orderState));
  }
  if (name === "selectPickup") {
    return JSON.stringify(selectPickup(input, orderState));
  }
  if (name === "selectDelivery") {
    return JSON.stringify(selectDelivery(input, orderState));
  }
  if (name === "getOrderTotal") {
    return JSON.stringify(calculateOrderTotal(orderState));
  }
  if (name === "getOrderSummary") {
    return JSON.stringify(buildOrderSummary(orderState));
  }
  if (name === "finalizeOrder") {
    return JSON.stringify(finalizeOrder(input, orderState));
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
    pickupTime: null, // customer's requested pickup time, or null for no preference
    deliveryAddress: null,
    deliveryApartment: null, // apartment/unit/suite, or null if not applicable
    deliveryInstructions: null,
    deliveryAddressConfirmed: false, // reset to false whenever address/apartment changes
    discount: null, // promotion id applied to this order, or null
    discountAmount: 0,
    total: 0,
    confirmed: false,
    status: "building", // "building" | "confirmed" | "cancelled"
    orderId: null, // set once finalizeOrder saves the order
    recommendedItemIds: [], // items already suggested this session — never suggested again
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
  const workingContents = [...history, userMessage].map((entry) => ({
    role: entry.role === "assistant" ? "model" : "user",
    parts: [{ text: entry.content }],
  }));
  const MAX_TOOL_ITERATIONS = 5;

  try {
    let reply = "Sorry, I'm having trouble completing that request. Please try again.";

    for (let i = 0; i < MAX_TOOL_ITERATIONS; i++) {
      const completion = await genAI.models.generateContent({
        model: MODEL,
        contents: workingContents,
        config: {
          systemInstruction: fullSystemPrompt,
          tools: [{ functionDeclarations }],
        },
      });

      const functionCalls = completion.functionCalls || [];
      if (functionCalls.length === 0) {
        reply = (completion.text || "").trim() || "Sorry, I didn't catch that — could you rephrase?";
        break;
      }

      workingContents.push(completion.candidates[0].content);

      const responseParts = functionCalls.map((call) => ({
        functionResponse: {
          id: call.id,
          name: call.name,
          response: { result: JSON.parse(executeTool(call.name, call.args, req.orderState)) },
        },
      }));

      workingContents.push({ role: "user", parts: responseParts });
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
    const rateLimited = err.status === 429;
    res.status(502).json({
      reply: rateLimited
        ? "Sorry, CafeBot is getting a lot of requests right now. Please wait a moment and try again."
        : "Sorry, I'm having trouble connecting right now. Please try again in a moment.",
      conversationHistory: [...history, userMessage],
    });
  }
});

app.get("/api/orders", (req, res) => {
  res.json(loadOrders());
});

app.post("/api/orders/:orderId/advance", (req, res) => {
  const orders = loadOrders();
  const order = orders.find((o) => o.orderId === req.params.orderId);
  if (!order) {
    return res.status(404).json({ error: "Order not found" });
  }

  const currentIndex = ORDER_STATUS_SEQUENCE.indexOf(order.status);
  if (currentIndex === -1 || currentIndex === ORDER_STATUS_SEQUENCE.length - 1) {
    return res.status(400).json({ error: `Order is already ${order.status} and cannot be advanced further.` });
  }

  order.status = ORDER_STATUS_SEQUENCE[currentIndex + 1];
  writeOrders(orders);
  res.json(order);
});

// Same dev/demo-only file-storage caveat as orders storage above.
const CONTACT_FILE = path.join(__dirname, "..", "data", "contact-messages.json");
const CONTACT_NAME_MAX = 100;
const CONTACT_EMAIL_MAX = 150;
const CONTACT_MESSAGE_MAX = 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function saveContactMessage({ name, email, message }) {
  const entry = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    name,
    email,
    message,
  };
  const existing = JSON.parse(fs.readFileSync(CONTACT_FILE, "utf8"));
  existing.push(entry);
  fs.writeFileSync(CONTACT_FILE, JSON.stringify(existing, null, 2));
  return entry;
}

app.post("/api/contact", (req, res) => {
  const { name, email, message } = req.body || {};

  if (typeof name !== "string" || !name.trim() || name.trim().length > CONTACT_NAME_MAX) {
    return res.status(400).json({ error: `Name is required and must be under ${CONTACT_NAME_MAX} characters.` });
  }
  if (typeof email !== "string" || !EMAIL_PATTERN.test(email.trim()) || email.trim().length > CONTACT_EMAIL_MAX) {
    return res.status(400).json({ error: "A valid email is required." });
  }
  if (typeof message !== "string" || !message.trim() || message.trim().length > CONTACT_MESSAGE_MAX) {
    return res.status(400).json({ error: `Message is required and must be under ${CONTACT_MESSAGE_MAX} characters.` });
  }

  saveContactMessage({ name: name.trim(), email: email.trim(), message: message.trim() });
  res.json({ success: true });
});

app.listen(PORT, () => {
  console.log(`CafeBot server running on http://localhost:${PORT}`);
});
