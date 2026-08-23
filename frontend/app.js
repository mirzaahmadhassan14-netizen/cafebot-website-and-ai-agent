const chatToggle = document.getElementById("chatToggle");
const chatWindow = document.getElementById("chatWindow");
const chatClose = document.getElementById("chatClose");
const chatForm = document.getElementById("chatForm");
const chatInput = document.getElementById("chatInput");
const chatMessages = document.getElementById("chatMessages");
const chatSend = chatForm.querySelector(".chat-send");

const navToggle = document.getElementById("navToggle");
const navList = document.getElementById("navList");
const contactForm = document.getElementById("contactForm");
const contactStatus = document.getElementById("contactStatus");
const contactSubmit = document.getElementById("contactSubmit");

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

navToggle.addEventListener("click", () => {
  const isOpen = navList.classList.toggle("open");
  navToggle.setAttribute("aria-expanded", String(isOpen));
  navToggle.setAttribute("aria-label", isOpen ? "Close menu" : "Open menu");
});

navList.addEventListener("click", (event) => {
  if (event.target.tagName === "A" && navList.classList.contains("open")) {
    navList.classList.remove("open");
    navToggle.setAttribute("aria-expanded", "false");
    navToggle.setAttribute("aria-label", "Open menu");
  }
});

contactForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const name = contactForm.name.value.trim();
  const email = contactForm.email.value.trim();
  const message = contactForm.message.value.trim();

  contactStatus.textContent = "Sending…";
  contactStatus.className = "contact-status";
  contactSubmit.disabled = true;

  try {
    const response = await fetch("/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, message }),
    });

    const data = await response.json();

    if (response.ok) {
      contactStatus.textContent = "Thanks! Your message has been sent — we'll get back to you soon.";
      contactStatus.className = "contact-status success";
      contactForm.reset();
    } else {
      contactStatus.textContent = data.error || "Something went wrong. Please try again.";
      contactStatus.className = "contact-status error";
    }
  } catch (err) {
    contactStatus.textContent = "Sorry, I couldn't reach the server. Please try again.";
    contactStatus.className = "contact-status error";
  } finally {
    contactSubmit.disabled = false;
  }
});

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
