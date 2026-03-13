const express = require("express");
const cors = require("cors");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

app.use(cors());
app.use(express.json());

// ── State ─────────────────────────────────────────────────────────────────────
const students = {};
let examState = { active: false, url: null, launchedAt: null };

function broadcast() {
  io.emit("students_update", Object.values(students));
  io.emit("exam_state", examState);
}

// ── Student endpoints ─────────────────────────────────────────────────────────

app.post("/status", (req, res) => {
  const { name, status } = req.body;
  if (!name) return res.status(400).json({ error: "name required" });

  if (!students[name]) {
    students[name] = {
      name,
      status,
      joinedAt: new Date().toISOString(),
      lastSeen: new Date().toISOString(),
      warnings: [],
    };
  } else {
    students[name].status = status;
    students[name].lastSeen = new Date().toISOString();
  }

  console.log(`[STATUS]  ${name} → ${status}`);
  broadcast();
  res.json({ ok: true });
});

app.post("/warning", (req, res) => {
  const { name, warning } = req.body;
  if (!name) return res.status(400).json({ error: "name required" });

  if (!students[name]) {
    students[name] = {
      name,
      status: "enabled",
      joinedAt: new Date().toISOString(),
      lastSeen: new Date().toISOString(),
      warnings: [],
    };
  }

  students[name].warnings.push({
    type: warning,
    time: new Date().toISOString(),
  });
  students[name].lastSeen = new Date().toISOString();

  console.log(`[WARNING] ${name} → ${warning}`);
  broadcast();
  res.json({ ok: true });
});

app.post("/heartbeat", (req, res) => {
  const { name } = req.body;
  if (name && students[name]) {
    students[name].lastSeen = new Date().toISOString();
  }
  res.json({ ok: true });
});

app.post("/leave", (req, res) => {
  const { name } = req.body;
  if (name && students[name]) {
    students[name].status = "disabled";
    students[name].lastSeen = new Date().toISOString();
    console.log(`[LEAVE]   ${name} went offline`);
    broadcast();
  }
  res.json({ ok: true });
});

// Extension polls this on startup (fallback if socket missed the launch event)
app.get("/exam", (req, res) => res.json(examState));

// ── Admin endpoints ───────────────────────────────────────────────────────────

app.post("/admin/launch", (req, res) => {
  const { url } = req.body;
  if (!url || !url.startsWith("http")) {
    return res.status(400).json({ error: "valid URL required" });
  }
  examState = { active: true, url, launchedAt: new Date().toISOString() };
  console.log(`[LAUNCH]  → ${url}`);
  io.emit("exam_launch", { url }); // → all extensions open this URL
  io.emit("exam_state", examState);
  res.json({ ok: true });
});

app.post("/admin/stop", (req, res) => {
  examState = { active: false, url: null, launchedAt: null };
  console.log(`[STOP]    Test ended`);
  io.emit("exam_stop"); // → all extensions close the exam tab
  io.emit("exam_state", examState);
  res.json({ ok: true });
});

app.get("/students", (req, res) => res.json(Object.values(students)));
app.get("/admin", (req, res) =>
  res.sendFile(path.join(__dirname, "admin.html"))
);

// ── Socket.io ─────────────────────────────────────────────────────────────────
io.on("connection", (socket) => {
  const type = socket.handshake.query.type || "unknown";
  console.log(`[SOCKET]  ${type} connected`);

  // Send current state immediately
  socket.emit("students_update", Object.values(students));
  socket.emit("exam_state", examState);

  // If extension connects while test is already running → open tab immediately
  if (type === "extension" && examState.active) {
    socket.emit("exam_launch", { url: examState.url });
  }

  socket.on("disconnect", () => console.log(`[SOCKET]  ${type} disconnected`));
});

// ── Start ─────────────────────────────────────────────────────────────────────
server.listen(3000, () => {
  console.log("✅  Server      → http://localhost:3000");
  console.log("📊  Admin panel → http://localhost:3000/admin");
});
