// Settings tab: config toggles persisted via IPC.

const BINDINGS = [
  ["cfg-native", "nativeNotificationsEnabled"],
  ["cfg-telegram", "telegramEnabled"],
  ["cfg-auto-accept", "autoAccept"],
  ["cfg-show-self", "showSelfStats"],
];

export function initSettings(state, api) {
  for (const [elId, configKey] of BINDINGS) {
    const el = document.getElementById(elId);
    el.addEventListener("change", async () => {
      const patch = { [configKey]: el.checked };
      await api.updateConfig(patch);
      Object.assign(state.config, patch);
    });
  }

  // Test overlay buttons
  const testOverlayBtn = document.getElementById("btn-test-overlay");
  const hideOverlayBtn = document.getElementById("btn-hide-overlay");
  if (testOverlayBtn) {
    testOverlayBtn.addEventListener("click", () => api.testOverlay());
  }
  if (hideOverlayBtn) {
    hideOverlayBtn.addEventListener("click", () => api.hideOverlay());
  }

  // Telegram token input
  const tokenInput = document.getElementById("telegram-token");
  const chatIdInput = document.getElementById("telegram-chat-id");
  const saveTelegramBtn = document.getElementById("save-telegram-btn");
  const telegramStatus = document.getElementById("telegram-status");

  // Save Telegram config button
  saveTelegramBtn.addEventListener("click", async () => {
    const token = tokenInput.value.trim();
    const chatId = chatIdInput.value.trim();

    if (!token || !chatId) {
      telegramStatus.textContent = "⚠️ Vui lòng nhập đầy đủ Bot Token và Chat ID";
      telegramStatus.className = "alert alert-error text-sm py-2";
      return;
    }

    try {
      const patch = {
        telegramBotToken: token,
        telegramChatId: chatId,
      };
      await api.updateConfig(patch);
      Object.assign(state.config, patch);
      telegramStatus.textContent = "✅ Đã lưu cấu hình Telegram";
      telegramStatus.className = "alert alert-success text-sm py-2";
    } catch (err) {
      telegramStatus.textContent = `❌ Lỗi khi lưu: ${err.message}`;
      telegramStatus.className = "alert alert-error text-sm py-2";
    }
  });
}

export function renderSettings(state) {
  for (const [elId, configKey] of BINDINGS) {
    const el = document.getElementById(elId);
    el.checked = !!state.config[configKey];
  }

  // Render Telegram config
  const tokenInput = document.getElementById("telegram-token");
  const chatIdInput = document.getElementById("telegram-chat-id");
  if (tokenInput) tokenInput.value = state.config.telegramBotToken || "";
  if (chatIdInput) chatIdInput.value = state.config.telegramChatId || "";
}
