const chatToggle = document.getElementById("chatToggle");
const chatWindow = document.getElementById("chatWindow");
const chatClose = document.getElementById("chatClose");
const chatForm = document.getElementById("chatForm");
const chatInput = document.getElementById("chatInput");
const chatMessages = document.getElementById("chatMessages");
const chatSend = chatForm.querySelector(".chat-send");

let conversationHistory = [];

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
  return bubble;
}

function addTypingIndicator() {
  const bubble = document.createElement("div");
  bubble.className = "chat-bubble chat-bubble-bot chat-typing";
  bubble.innerHTML = "<span></span><span></span><span></span>";
  chatMessages.appendChild(bubble);
  chatMessages.scrollTop = chatMessages.scrollHeight;
  return bubble;
}

function resolveTypingIndicator(bubble, text) {
  bubble.classList.remove("chat-typing");
  bubble.textContent = text;
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

chatToggle.addEventListener("click", toggleChat);
chatClose.addEventListener("click", closeChat);

chatForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;

  addBubble(text, "user");
  chatInput.value = "";
  chatInput.disabled = true;
  chatSend.disabled = true;

  const typingBubble = addTypingIndicator();

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text, conversationHistory }),
    });

    const data = await response.json();
    resolveTypingIndicator(typingBubble, data.reply || "Sorry, something went wrong.");
    if (Array.isArray(data.conversationHistory)) {
      conversationHistory = data.conversationHistory;
    }
  } catch (err) {
    resolveTypingIndicator(typingBubble, "Sorry, I couldn't reach the server. Please try again.");
  } finally {
    chatInput.disabled = false;
    chatSend.disabled = false;
    chatInput.focus();
  }
});
