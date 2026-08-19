const MOCK_REPLY = "Hi! I'm CafeBot. My AI brain isn't connected yet.";

const chatToggle = document.getElementById("chatToggle");
const chatWindow = document.getElementById("chatWindow");
const chatClose = document.getElementById("chatClose");
const chatForm = document.getElementById("chatForm");
const chatInput = document.getElementById("chatInput");
const chatMessages = document.getElementById("chatMessages");

function openChat() {
  chatWindow.hidden = false;
  chatToggle.setAttribute("aria-expanded", "true");
  chatToggle.setAttribute("aria-label", "Close chat with CafeBot");
  chatInput.focus();
}

function closeChat() {
  chatWindow.hidden = true;
  chatToggle.setAttribute("aria-expanded", "false");
  chatToggle.setAttribute("aria-label", "Open chat with CafeBot");
}

function toggleChat() {
  if (chatWindow.hidden) {
    openChat();
  } else {
    closeChat();
  }
}

function addBubble(text, sender) {
  const bubble = document.createElement("div");
  bubble.className = `chat-bubble chat-bubble-${sender}`;
  bubble.textContent = text;
  chatMessages.appendChild(bubble);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

chatToggle.addEventListener("click", toggleChat);
chatClose.addEventListener("click", closeChat);

chatForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;

  addBubble(text, "user");
  chatInput.value = "";

  addBubble(MOCK_REPLY, "bot");
});
