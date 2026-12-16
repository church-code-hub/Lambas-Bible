
function openWhatsAppInbox() {
  showView("whatsAppView");
}

async function loadWhatsAppMessages() {
  const container = document.getElementById("whatsAppMessages");
  showReportSkeleton(container, 3);
  try {
    const result = await apiCall("get_whatsapp_messages");
    if (!result?.success || !Array.isArray(result.messages)) {
      throw new Error(
        result?.message || translations[currentLang].whatsAppMessagesFailed,
      );
    }
    renderWhatsAppMessages(result.messages, container);
  } catch (error) {
    container.replaceChildren();
    showToast(
      error.message || translations[currentLang].whatsAppMessagesFailed,
      "error",
    );
  }
}

function renderWhatsAppMessages(messages, container) {
  if (!messages.length) {
    const empty = document.createElement("p");
    empty.className = "report-note";
    empty.textContent = translations[currentLang].whatsAppMessagesEmpty;
    container.replaceChildren(empty);
    return;
  }
  const panel = document.createElement("section");
  panel.className = "report-panel whatsapp-messages";
  messages.forEach((message) => {
    const row = document.createElement("article");
    row.className = "whatsapp-message";
    const heading = document.createElement("strong");
    heading.textContent = [message.name, message.phone]
      .filter(Boolean)
      .join(" · ");
    const body = document.createElement("p");
    body.textContent = message.message || "";
    const timestamp = document.createElement("small");
    const parsedTimestamp = new Date(message.timestamp);
    timestamp.textContent = Number.isNaN(parsedTimestamp.getTime())
      ? ""
      : parsedTimestamp.toLocaleString(currentLang === "ar" ? "ar" : "en");
    const direction = document.createElement("small");
    direction.textContent =
      message.direction === "outbound"
        ? translations[currentLang].whatsAppOutbound
        : translations[currentLang].whatsAppInbound;
    row.append(heading, body, timestamp, direction);
    if (message.direction === "inbound" && message.phone) {
      const form = document.createElement("form");
      form.className = "whatsapp-reply-form";
      const input = document.createElement("input");
      input.type = "text";
      input.maxLength = 4096;
      input.required = true;
      input.placeholder = translations[currentLang].whatsAppReplyPlaceholder;
      input.setAttribute("aria-label", translations[currentLang].whatsAppReplyPlaceholder);
      const button = document.createElement("button");
      button.type = "submit";
      button.className = "btn secondary";
      button.textContent = translations[currentLang].whatsAppReply;
      form.append(input, button);
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const reply = input.value.trim();
        if (!reply || button.disabled) return;
        button.disabled = true;
        button.setAttribute("aria-busy", "true");
        try {
          const result = await apiCall("send_whatsapp_text", {
            phone: message.phone,
            message: reply,
          });
          if (!result?.success) {
            throw new Error(
              result?.message || translations[currentLang].whatsAppReplyFailed,
            );
          }
          showToast(translations[currentLang].whatsAppReplySent, "success");
          await loadWhatsAppMessages();
        } catch (error) {
          showToast(
            error.message || translations[currentLang].whatsAppReplyFailed,
            "error",
          );
        } finally {
          button.disabled = false;
          button.removeAttribute("aria-busy");
        }
      });
      row.appendChild(form);
    }
    panel.appendChild(row);
  });
  container.replaceChildren(panel);
}

