"""GUI wrapper for push-tokens.mjs --watch.

Spawns the Node script as a subprocess, streams stdout into a log view,
and exposes a system tray icon so the window can be hidden while the
worker keeps refreshing tokens in the background.

Run with:
    pythonw scripts\\push_tokens_gui.py        # no console window
    python  scripts\\push_tokens_gui.py        # with console (for debugging)
"""

from __future__ import annotations

import os
import queue
import re
import subprocess
import sys
import threading
import time
import tkinter as tk
from pathlib import Path
from tkinter import scrolledtext, ttk

import pystray
from PIL import Image, ImageDraw

PROJECT_ROOT = Path(__file__).resolve().parent.parent
NODE_EXE = r"C:\Program Files\nodejs\node.exe"
SCRIPT_PATH = PROJECT_ROOT / "scripts" / "push-tokens.mjs"

# Status colors used both for status label and tray icon.
STATUS_COLORS = {
    "stopped": "#888888",
    "starting": "#e9a93a",
    "running": "#3acc5c",
    "refreshing": "#3aa7e9",
    "error": "#e94f3a",
}


def make_tray_image(color: str) -> Image.Image:
    """Solid-color circle on transparent background — used as tray icon."""
    size = 64
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.ellipse((4, 4, size - 4, size - 4), fill=color)
    return img


class Worker:
    """Manages the node subprocess and exposes its lifecycle to the GUI."""

    def __init__(self, on_line, on_status):
        self.on_line = on_line  # callable(str)
        self.on_status = on_status  # callable(str)
        self.proc: subprocess.Popen | None = None
        self._reader_thread: threading.Thread | None = None

    def is_running(self) -> bool:
        return self.proc is not None and self.proc.poll() is None

    def start(self, *, watch: bool) -> None:
        if self.is_running():
            self.on_line("[gui] already running\n")
            return
        args = [NODE_EXE, str(SCRIPT_PATH)]
        if watch:
            args.append("--watch")
        self.on_status("starting")
        self.on_line(f"[gui] spawning: {' '.join(args)}\n")
        # CREATE_NO_WINDOW so the spawned node has no console flash.
        creationflags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
        self.proc = subprocess.Popen(
            args,
            cwd=str(PROJECT_ROOT),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
            creationflags=creationflags,
        )
        self._reader_thread = threading.Thread(
            target=self._reader_loop, daemon=True
        )
        self._reader_thread.start()

    def stop(self) -> None:
        if not self.is_running():
            return
        self.on_line("[gui] terminating subprocess\n")
        try:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        except Exception as e:
            self.on_line(f"[gui] stop error: {e}\n")
        self.on_status("stopped")

    def _reader_loop(self) -> None:
        assert self.proc and self.proc.stdout
        for line in self.proc.stdout:
            self.on_line(line)
        code = self.proc.wait()
        self.on_line(f"[gui] subprocess exited (code={code})\n")
        self.on_status("stopped" if code == 0 else "error")


class App:
    def __init__(self) -> None:
        self.root = tk.Tk()
        self.root.title("LoL Tracker — Token Refresher")
        self.root.geometry("720x460")
        self.root.minsize(560, 320)

        self.log_queue: queue.Queue[str] = queue.Queue()
        self.status_var = tk.StringVar(value="stopped")
        self.last_refresh_var = tk.StringVar(value="—")

        self._build_ui()

        self.worker = Worker(
            on_line=lambda s: self.log_queue.put(s),
            on_status=self._set_status,
        )

        # Tray icon — set up but not started until user minimizes.
        self.tray_icon: pystray.Icon | None = None
        self._build_tray()

        self.root.protocol("WM_DELETE_WINDOW", self._on_close_to_tray)
        self.root.bind("<Unmap>", self._on_unmap)

        # Pump log queue every 100ms.
        self.root.after(100, self._pump_log_queue)

    # ---------- UI ----------

    def _build_ui(self) -> None:
        top = ttk.Frame(self.root, padding=8)
        top.pack(fill=tk.X)

        ttk.Button(top, text="Start (watch)", command=self._on_start).pack(
            side=tk.LEFT, padx=(0, 4)
        )
        ttk.Button(top, text="Stop", command=self._on_stop).pack(
            side=tk.LEFT, padx=4
        )
        ttk.Button(top, text="Refresh now", command=self._on_refresh_once).pack(
            side=tk.LEFT, padx=4
        )
        ttk.Button(top, text="Hide to tray", command=self._hide_to_tray).pack(
            side=tk.RIGHT
        )

        status_frame = ttk.Frame(self.root, padding=(8, 0, 8, 4))
        status_frame.pack(fill=tk.X)
        ttk.Label(status_frame, text="Status:").pack(side=tk.LEFT)
        self.status_label = tk.Label(
            status_frame,
            textvariable=self.status_var,
            fg="white",
            bg=STATUS_COLORS["stopped"],
            padx=8,
            pady=2,
        )
        self.status_label.pack(side=tk.LEFT, padx=6)
        ttk.Label(status_frame, text="Last refresh:").pack(side=tk.LEFT, padx=(16, 4))
        ttk.Label(status_frame, textvariable=self.last_refresh_var).pack(side=tk.LEFT)

        self.log_view = scrolledtext.ScrolledText(
            self.root,
            wrap=tk.NONE,
            font=("Consolas", 9),
            bg="#1e1e1e",
            fg="#dcdcdc",
            insertbackground="white",
        )
        self.log_view.pack(fill=tk.BOTH, expand=True, padx=8, pady=(0, 8))
        self.log_view.configure(state=tk.DISABLED)

    def _set_status(self, status: str) -> None:
        # Worker callbacks run on background thread — marshal to UI thread.
        self.root.after(0, self._apply_status, status)

    def _apply_status(self, status: str) -> None:
        self.status_var.set(status)
        color = STATUS_COLORS.get(status, "#888888")
        self.status_label.configure(bg=color)
        if self.tray_icon is not None:
            self.tray_icon.icon = make_tray_image(color)
            self.tray_icon.title = f"LoL Tracker — {status}"

    def _append_log(self, text: str) -> None:
        self.log_view.configure(state=tk.NORMAL)
        self.log_view.insert(tk.END, text)
        # Keep log size bounded — drop oldest if over 5k lines.
        line_count = int(self.log_view.index("end-1c").split(".")[0])
        if line_count > 5000:
            self.log_view.delete("1.0", f"{line_count - 4000}.0")
        self.log_view.see(tk.END)
        self.log_view.configure(state=tk.DISABLED)

    def _pump_log_queue(self) -> None:
        drained = []
        try:
            while True:
                drained.append(self.log_queue.get_nowait())
        except queue.Empty:
            pass
        if drained:
            joined = "".join(drained)
            self._append_log(joined)
            self._scan_for_status_signals(joined)
        self.root.after(100, self._pump_log_queue)

    def _scan_for_status_signals(self, text: str) -> None:
        # Watch for known push-tokens.mjs output lines to update status.
        if "reauth..." in text:
            self._set_status("refreshing")
        if re.search(r"✓ workflow triggered|✓ RIOT_PAS_TOKEN pushed", text):
            self._set_status("running")
            self.last_refresh_var.set(time.strftime("%H:%M:%S"))
        if "FATAL" in text or "refresh failed" in text:
            self._set_status("error")

    # ---------- Button handlers ----------

    def _on_start(self) -> None:
        self.worker.start(watch=True)

    def _on_stop(self) -> None:
        self.worker.stop()

    def _on_refresh_once(self) -> None:
        # If watcher is running, just signal — actually simplest UX: spawn
        # a one-shot run in parallel. push-tokens.mjs is safe to run twice
        # back-to-back; second run just overwrites the same secrets.
        threading.Thread(target=self._run_once_blocking, daemon=True).start()

    def _run_once_blocking(self) -> None:
        self.log_queue.put("[gui] one-shot refresh\n")
        creationflags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
        try:
            proc = subprocess.Popen(
                [NODE_EXE, str(SCRIPT_PATH)],
                cwd=str(PROJECT_ROOT),
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                bufsize=1,
                creationflags=creationflags,
            )
            assert proc.stdout
            for line in proc.stdout:
                self.log_queue.put(line)
            proc.wait()
        except Exception as e:
            self.log_queue.put(f"[gui] one-shot failed: {e}\n")

    # ---------- Tray ----------

    def _build_tray(self) -> None:
        menu = pystray.Menu(
            pystray.MenuItem("Show window", self._show_from_tray, default=True),
            pystray.MenuItem("Refresh now", lambda: self._on_refresh_once()),
            pystray.MenuItem(
                "Start (watch)",
                lambda: self._on_start(),
                enabled=lambda _: not self.worker.is_running(),
            ),
            pystray.MenuItem(
                "Stop",
                lambda: self._on_stop(),
                enabled=lambda _: self.worker.is_running(),
            ),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem("Quit", self._quit),
        )
        self.tray_icon = pystray.Icon(
            "lol-tracker-tokens",
            make_tray_image(STATUS_COLORS["stopped"]),
            "LoL Tracker — stopped",
            menu,
        )

    def _ensure_tray_running(self) -> None:
        if self.tray_icon is None:
            return
        # pystray runs its own loop in a background thread.
        if not getattr(self.tray_icon, "_running", False):
            threading.Thread(target=self.tray_icon.run, daemon=True).start()

    def _hide_to_tray(self) -> None:
        self._ensure_tray_running()
        self.root.withdraw()

    def _on_close_to_tray(self) -> None:
        # X button hides to tray instead of quitting — explicit "Quit" in
        # tray menu is the only way to exit.
        self._hide_to_tray()

    def _on_unmap(self, _event) -> None:
        # When minimized, hide to tray instead of taskbar.
        if self.root.state() == "iconic":
            self._hide_to_tray()

    def _show_from_tray(self, *_args) -> None:
        def restore():
            self.root.deiconify()
            self.root.state("normal")
            self.root.lift()
            self.root.focus_force()
        self.root.after(0, restore)

    def _quit(self, *_args) -> None:
        def shutdown():
            self.worker.stop()
            if self.tray_icon is not None:
                self.tray_icon.stop()
            self.root.destroy()
        self.root.after(0, shutdown)

    # ---------- Lifecycle ----------

    def run(self) -> None:
        self.root.mainloop()


def main() -> None:
    if not SCRIPT_PATH.exists():
        print(f"FATAL: script not found at {SCRIPT_PATH}", file=sys.stderr)
        sys.exit(1)
    if not Path(NODE_EXE).exists():
        print(f"FATAL: node.exe not found at {NODE_EXE}", file=sys.stderr)
        sys.exit(1)
    App().run()


if __name__ == "__main__":
    main()
