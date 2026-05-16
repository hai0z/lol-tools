const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("overlay", {
  on: (channel, callback) => {
    if (channel !== "overlay:update") return () => {};
    const handler = (_e, payload) => callback(payload);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.off(channel, handler);
  },
  hide: () => ipcRenderer.send("overlay:hide"),
  // Toggle mouse capture so the close button is actually clickable.
  // When `active=true`, this window stops being click-through.
  setMouseActive: (active) => ipcRenderer.send("overlay:set-mouse", active),
});
