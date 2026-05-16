// Collects events into a buffer; when no new event arrives within `delayMs`,
// flushes the whole buffer via `onFlush(events)`.
//
// Used to merge bursts of notifications (e.g. 3 friends entering the same
// match within seconds) into a single Telegram message.
export class Debouncer {
  constructor({ delayMs, onFlush, logger = console }) {
    this.delayMs = delayMs;
    this.onFlush = onFlush;
    this.logger = logger;
    this.buffer = [];
    this.timer = null;
  }

  push(event) {
    this.buffer.push(event);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.#flush(), this.delayMs);
  }

  #flush() {
    if (this.buffer.length === 0) return;
    const events = this.buffer;
    this.buffer = [];
    this.timer = null;
    Promise.resolve(this.onFlush(events)).catch((err) =>
      this.logger.error(`debouncer flush failed: ${err.message}`),
    );
  }

  // Force flush now (e.g. on shutdown).
  flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.#flush();
  }
}
