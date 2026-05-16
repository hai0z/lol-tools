// Telegram bot command handler for managing watchlist remotely

export class TelegramBot {
    constructor({ botToken, chatId, onWatchlistUpdate, getFriendsList, logger = console }) {
        this.botToken = botToken;
        this.chatId = chatId;
        this.onWatchlistUpdate = onWatchlistUpdate;
        this.getFriendsList = getFriendsList;
        this.logger = logger;
        this.lastUpdateId = 0;
        this.polling = false;
        this.pollInterval = null;
    }

    start() {
        if (this.polling) return;
        this.polling = true;
        this.logger.log("[telegram-bot] Starting command polling");
        this.pollInterval = setInterval(() => this.poll(), 3000);
    }

    stop() {
        if (!this.polling) return;
        this.polling = false;
        if (this.pollInterval) {
            clearInterval(this.pollInterval);
            this.pollInterval = null;
        }
        this.logger.log("[telegram-bot] Stopped command polling");
    }

    async poll() {
        try {
            const url = `https://api.telegram.org/bot${this.botToken}/getUpdates?offset=${this.lastUpdateId + 1}&timeout=1`;
            const res = await fetch(url);
            if (!res.ok) return;

            const data = await res.json();
            if (!data.ok || !data.result || data.result.length === 0) return;

            for (const update of data.result) {
                this.lastUpdateId = Math.max(this.lastUpdateId, update.update_id);

                const message = update.message;
                if (!message || !message.text) continue;

                // Only respond to messages from the configured chat
                if (String(message.chat.id) !== String(this.chatId)) continue;

                await this.handleCommand(message.text);
            }
        } catch (err) {
            this.logger.warn(`[telegram-bot] Poll error: ${err.message}`);
        }
    }

    async handleCommand(text) {
        const trimmed = text.trim();

        if (trimmed === "/start" || trimmed === "/help") {
            await this.sendMessage(
                `<b>🎮 LoL Friends Tracker Bot</b>\n\n` +
                `<b>Commands:</b>\n` +
                `/list - Xem tất cả friends\n` +
                `/watchlist - Xem danh sách đang theo dõi\n` +
                `/watch &lt;tên&gt; - Thêm friend vào watchlist\n` +
                `/unwatch &lt;tên&gt; - Bỏ friend khỏi watchlist\n` +
                `/search &lt;tên&gt; - Tìm friend theo tên\n\n` +
                `<i>Ví dụ: /watch Faker#KR1</i>`
            );
            return;
        }

        if (trimmed === "/list") {
            await this.handleListCommand();
            return;
        }

        if (trimmed === "/watchlist") {
            await this.handleWatchlistCommand();
            return;
        }

        if (trimmed.startsWith("/watch ")) {
            const name = trimmed.substring(7).trim();
            await this.handleWatchCommand(name);
            return;
        }

        if (trimmed.startsWith("/unwatch ")) {
            const name = trimmed.substring(9).trim();
            await this.handleUnwatchCommand(name);
            return;
        }

        if (trimmed.startsWith("/search ")) {
            const query = trimmed.substring(8).trim();
            await this.handleSearchCommand(query);
            return;
        }
    }

    async handleListCommand() {
        const friends = await this.getFriendsList();
        if (!friends || friends.length === 0) {
            await this.sendMessage("❌ Không có friend nào");
            return;
        }

        const online = friends.filter(f => f.online);
        const offline = friends.filter(f => !f.online);

        let msg = `<b>📋 Danh sách Friends (${friends.length})</b>\n\n`;

        if (online.length > 0) {
            msg += `<b>🟢 Online (${online.length})</b>\n`;
            for (const f of online.slice(0, 20)) {
                const star = f.watched ? "⭐" : "";
                msg += `${star} ${this.escape(f.label)}\n`;
            }
            if (online.length > 20) {
                msg += `<i>... và ${online.length - 20} người khác</i>\n`;
            }
            msg += "\n";
        }

        if (offline.length > 0) {
            msg += `<b>⚫ Offline (${offline.length})</b>\n`;
            for (const f of offline.slice(0, 10)) {
                const star = f.watched ? "⭐" : "";
                msg += `${star} ${this.escape(f.label)}\n`;
            }
            if (offline.length > 10) {
                msg += `<i>... và ${offline.length - 10} người khác</i>\n`;
            }
        }

        msg += `\n<i>⭐ = Đang theo dõi</i>`;
        await this.sendMessage(msg);
    }

    async handleWatchlistCommand() {
        const friends = await this.getFriendsList();
        const watched = friends.filter(f => f.watched);

        if (watched.length === 0) {
            await this.sendMessage("📋 Watchlist trống\n\nDùng /watch &lt;tên&gt; để thêm friend");
            return;
        }

        let msg = `<b>⭐ Watchlist (${watched.length})</b>\n\n`;
        for (const f of watched) {
            const status = f.online ? "🟢" : "⚫";
            msg += `${status} ${this.escape(f.label)}\n`;
        }
        msg += `\n<i>Dùng /unwatch &lt;tên&gt; để bỏ theo dõi</i>`;
        await this.sendMessage(msg);
    }

    async handleWatchCommand(name) {
        if (!name) {
            await this.sendMessage("❌ Vui lòng nhập tên friend\n\nVí dụ: /watch Faker#KR1");
            return;
        }

        const friends = await this.getFriendsList();
        const nameLower = name.toLowerCase();
        const found = friends.find(f => f.label.toLowerCase() === nameLower);

        if (!found) {
            await this.sendMessage(`❌ Không tìm thấy friend: ${this.escape(name)}\n\nDùng /search ${this.escape(name)} để tìm kiếm`);
            return;
        }

        if (found.watched) {
            await this.sendMessage(`⭐ ${this.escape(found.label)} đã có trong watchlist rồi`);
            return;
        }

        // Add to watchlist
        const watched = friends.filter(f => f.watched).map(f => f.label.toLowerCase());
        watched.push(found.label.toLowerCase());
        await this.onWatchlistUpdate(watched);

        await this.sendMessage(`✅ Đã thêm ${this.escape(found.label)} vào watchlist\n\n<i>Bạn sẽ nhận thông báo khi họ online/vào trận/xong trận</i>`);
    }

    async handleUnwatchCommand(name) {
        if (!name) {
            await this.sendMessage("❌ Vui lòng nhập tên friend\n\nVí dụ: /unwatch Faker#KR1");
            return;
        }

        const friends = await this.getFriendsList();
        const nameLower = name.toLowerCase();
        const found = friends.find(f => f.label.toLowerCase() === nameLower);

        if (!found) {
            await this.sendMessage(`❌ Không tìm thấy friend: ${this.escape(name)}`);
            return;
        }

        if (!found.watched) {
            await this.sendMessage(`${this.escape(found.label)} không có trong watchlist`);
            return;
        }

        // Remove from watchlist
        const watched = friends.filter(f => f.watched && f.label.toLowerCase() !== nameLower).map(f => f.label.toLowerCase());
        await this.onWatchlistUpdate(watched);

        await this.sendMessage(`✅ Đã bỏ ${this.escape(found.label)} khỏi watchlist`);
    }

    async handleSearchCommand(query) {
        if (!query) {
            await this.sendMessage("❌ Vui lòng nhập từ khóa tìm kiếm\n\nVí dụ: /search faker");
            return;
        }

        const friends = await this.getFriendsList();
        const queryLower = query.toLowerCase();
        const results = friends.filter(f => f.label.toLowerCase().includes(queryLower));

        if (results.length === 0) {
            await this.sendMessage(`❌ Không tìm thấy friend nào với từ khóa: ${this.escape(query)}`);
            return;
        }

        let msg = `<b>🔍 Kết quả tìm kiếm "${this.escape(query)}" (${results.length})</b>\n\n`;
        for (const f of results.slice(0, 20)) {
            const status = f.online ? "🟢" : "⚫";
            const star = f.watched ? "⭐" : "";
            msg += `${status} ${star} ${this.escape(f.label)}\n`;
        }
        if (results.length > 20) {
            msg += `\n<i>... và ${results.length - 20} kết quả khác</i>`;
        }
        msg += `\n\n<i>Dùng /watch &lt;tên đầy đủ&gt; để thêm vào watchlist</i>`;
        await this.sendMessage(msg);
    }

    async sendMessage(text) {
        try {
            const url = `https://api.telegram.org/bot${this.botToken}/sendMessage`;
            const res = await fetch(url, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                    chat_id: this.chatId,
                    text,
                    parse_mode: "HTML",
                    disable_web_page_preview: true,
                }),
            });
            if (!res.ok) {
                const body = await res.text().catch(() => "");
                throw new Error(`Telegram ${res.status}: ${body.slice(0, 200)}`);
            }
        } catch (err) {
            this.logger.warn(`[telegram-bot] Send failed: ${err.message}`);
        }
    }

    escape(s) {
        return String(s)
            .replaceAll("&", "&amp;")
            .replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;");
    }
}
