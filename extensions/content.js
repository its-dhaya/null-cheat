// content.js — injected into every page
// Reports student presence and monitors behaviour on the exam tab

const SERVER = "http://localhost:3000";

// ── Get student name ──────────────────────────────────────────────────────────
let studentName = localStorage.getItem("exam_student_name");

// Fallback: ask if somehow not set
if (!studentName) {
  const entered = prompt("📋 Enter your name for the exam:");
  if (entered && entered.trim()) {
    studentName = entered.trim();
    localStorage.setItem("exam_student_name", studentName);
    // Also save to extension storage and notify background
    chrome.runtime.sendMessage({ type: "SET_NAME", name: studentName });
  }
}

if (!studentName) {
  console.warn("[ExamMonitor] No name — monitoring inactive on this tab.");
} else {
  init();
}

// ── Init ──────────────────────────────────────────────────────────────────────
function init() {
  console.log(`[ExamMonitor] Monitoring: ${studentName}`);

  sendStatus("enabled");

  // Heartbeat every 30s
  setInterval(sendHeartbeat, 30000);

  // Tab switched away
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      sendWarning("tab_switch");
    } else {
      sendStatus("enabled");
    }
  });

  // Window lost focus (alt-tab, different app)
  window.addEventListener("blur", () => sendWarning("window_blur"));

  // Page closed / navigated away
  window.addEventListener("beforeunload", () => {
    navigator.sendBeacon(
      `${SERVER}/leave`,
      JSON.stringify({ name: studentName })
    );
  });
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function sendStatus(status) {
  fetch(`${SERVER}/status`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: studentName, status }),
  }).catch(() => {});
}

function sendWarning(type) {
  fetch(`${SERVER}/warning`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: studentName, warning: type }),
  }).catch(() => {});

  // Update warning count in storage so popup can read it
  chrome.storage.local.get("session_warnings", ({ session_warnings }) => {
    chrome.storage.local.set({ session_warnings: (session_warnings || 0) + 1 });
  });
}

function sendHeartbeat() {
  fetch(`${SERVER}/heartbeat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: studentName }),
  }).catch(() => {});
}
