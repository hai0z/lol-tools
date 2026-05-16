const e = require("electron");
console.log("type:", typeof e);
console.log("Object.keys:", e && typeof e === "object" ? Object.keys(e).slice(0, 20) : "n/a");
console.log("e.app type:", e?.app ? typeof e.app : "undef");
console.log("process.versions.electron:", process.versions.electron);
console.log("process.type:", process.type);
