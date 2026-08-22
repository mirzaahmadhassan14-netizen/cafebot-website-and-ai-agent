const NEXT_LABEL = {
  NEW: "Start Preparing",
  PREPARING: "Mark Ready",
  READY: "Complete",
};

const ordersEl = document.getElementById("orders");
const refreshBtn = document.getElementById("refreshBtn");

function escapeHtml(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatMoney(amount) {
  return `$${Number(amount).toFixed(2)}`;
}

function formatFulfillment(fulfillment) {
  if (!fulfillment || !fulfillment.orderType) {
    return "Fulfillment not set";
  }
  if (fulfillment.orderType === "pickup") {
    const time = fulfillment.pickupTime ? ` &middot; ${escapeHtml(fulfillment.pickupTime)}` : "";
    return `Pickup &mdash; ${escapeHtml(fulfillment.customerName) || "—"}${time}`;
  }
  if (fulfillment.orderType === "delivery") {
    const apt = fulfillment.apartment ? `, ${escapeHtml(fulfillment.apartment)}` : "";
    const instructions = fulfillment.deliveryInstructions
      ? ` (${escapeHtml(fulfillment.deliveryInstructions)})`
      : "";
    return (
      `Delivery &mdash; ${escapeHtml(fulfillment.customerName) || "—"} &middot; ` +
      `${escapeHtml(fulfillment.phone) || "—"} &middot; ${escapeHtml(fulfillment.address) || "—"}${apt}${instructions}`
    );
  }
  return escapeHtml(fulfillment.orderType);
}

function renderOrderItems(items) {
  return items
    .map((item) => {
      const options =
        item.options && item.options.length
          ? `<div class="opts">${escapeHtml(item.options.join(", "))}</div>`
          : "";
      return `<li>${item.quantity}x ${escapeHtml(item.name)} (${escapeHtml(item.size)})${options}</li>`;
    })
    .join("");
}

function renderOrders(orders) {
  if (!orders.length) {
    ordersEl.innerHTML = '<p class="empty">No orders yet.</p>';
    return;
  }

  ordersEl.innerHTML = orders
    .map((order) => {
      const nextLabel = NEXT_LABEL[order.status];
      const actionHtml = nextLabel
        ? `<button type="button" class="btn advance-btn" data-order-id="${escapeHtml(order.orderId)}">${nextLabel}</button>`
        : "";

      return `
        <article class="order-card">
          <div class="order-top">
            <div>
              <div class="order-id" title="${escapeHtml(order.orderId)}">#${escapeHtml(order.orderId.slice(0, 8))}</div>
              <div class="order-time">${escapeHtml(new Date(order.timestamp).toLocaleString())}</div>
            </div>
            <span class="status-badge status-${order.status}">${order.status}</span>
          </div>
          <ul class="order-items">${renderOrderItems(order.items)}</ul>
          <div class="order-meta">${formatFulfillment(order.fulfillment)}</div>
          <div class="order-bottom">
            <span class="order-total">Total: ${formatMoney(order.pricing.total)}</span>
            ${actionHtml}
          </div>
        </article>
      `;
    })
    .join("");
}

async function loadOrders() {
  ordersEl.innerHTML = '<p class="empty">Loading&hellip;</p>';
  try {
    const res = await fetch("/api/orders");
    if (!res.ok) throw new Error("Failed to load orders");
    const orders = await res.json();
    orders.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    renderOrders(orders);
  } catch (err) {
    ordersEl.innerHTML = '<p class="error">Could not load orders. Try refreshing.</p>';
  }
}

async function advanceOrder(orderId, button) {
  button.disabled = true;
  try {
    const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/advance`, { method: "POST" });
    if (!res.ok) throw new Error("Failed to advance order");
    await loadOrders();
  } catch (err) {
    button.disabled = false;
    alert("Could not update the order status. Please try again.");
  }
}

ordersEl.addEventListener("click", (event) => {
  const button = event.target.closest(".advance-btn");
  if (!button) return;
  advanceOrder(button.dataset.orderId, button);
});

refreshBtn.addEventListener("click", loadOrders);

loadOrders();
