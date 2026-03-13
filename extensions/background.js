// background.js — Service Worker
// Connects to server via Socket.io, handles exam_launch and exam_stop

const SERVER = "http://localhost:3000";

let examTabId = null; // track the tab we opened for the exam
let socket = null;

// ── Load socket.io client from server ────────────────────────────────────────
// We import it as a module since MV3 service workers support importScripts
importScripts(`${SERVER}/socket.io/socket.io.js`);

function connectSocket() {
  socket = io(SERVER, {
    query: { type: "extension" },
    transports: ["websocket", "polling"],
    reconnectionDelay: 2000,
  });

  socket.on("connect", () => {
    console.log("[ExamMonitor BG] Socket connected:", socket.id);
  });

  socket.on("disconnect", () => {
    console.log("[ExamMonitor BG] Socket disconnected, will retry...");
  });

  // ── Admin launched the exam ──────────────────────────────────────────────
  socket.on("exam_launch", async ({ url }) => {
    console.log("[ExamMonitor BG] exam_launch received →", url);

    // Only open if student has entered their name
    const data = await chrome.storage.local.get("exam_student_name");
    if (!data.exam_student_name) {
      console.warn(
        "[ExamMonitor BG] No student name set — tab not opened yet."
      );
      // Store the pending URL; popup will open tab once name is entered
      await chrome.storage.local.set({ pending_exam_url: url });
      return;
    }

    openExamTab(url);
  });

  // ── Admin stopped the exam ───────────────────────────────────────────────
  socket.on("exam_stop", async () => {
    console.log("[ExamMonitor BG] exam_stop received");

    if (examTabId !== null) {
      try {
        await chrome.tabs.remove(examTabId);
        console.log("[ExamMonitor BG] Exam tab closed:", examTabId);
      } catch (e) {
        console.warn("[ExamMonitor BG] Tab already closed");
      }
      examTabId = null;
    }

    await chrome.storage.local.remove("exam_tab_id");
    await chrome.storage.local.remove("pending_exam_url");
  });
}

// ── Open exam tab ─────────────────────────────────────────────────────────────
async function openExamTab(url) {
  // Don't open a duplicate tab
  if (examTabId !== null) {
    try {
      await chrome.tabs.get(examTabId);
      chrome.tabs.update(examTabId, { active: true });
      return;
    } catch (e) {
      examTabId = null; // tab was closed externally
    }
  }

  const tab = await chrome.tabs.create({ url, active: true });
  examTabId = tab.id;
  await chrome.storage.local.set({ exam_tab_id: tab.id });
  console.log("[ExamMonitor BG] Exam tab opened:", tab.id, url);
}

// ── Messages from popup ───────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "SET_NAME") {
    chrome.storage.local.set({ exam_student_name: msg.name });
    sendResponse({ ok: true });

    // If there was a pending exam URL waiting for a name → open it now
    chrome.storage.local.get("pending_exam_url", ({ pending_exam_url }) => {
      if (pending_exam_url) {
        openExamTab(pending_exam_url);
        chrome.storage.local.remove("pending_exam_url");
      }
    });
  }

  if (msg.type === "GET_NAME") {
    chrome.storage.local.get("exam_student_name", (data) => {
      sendResponse({ name: data.exam_student_name || null });
    });
    return true; // async
  }

  if (msg.type === "OPEN_EXAM_TAB") {
    openExamTab(msg.url);
    sendResponse({ ok: true });
  }
});

// ── Tab removed listener ──────────────────────────────────────────────────────
chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === examTabId) {
    examTabId = null;
    chrome.storage.local.remove("exam_tab_id");
  }
});

// ── Extension installed ───────────────────────────────────────────────────────
chrome.runtime.onInstalled.addListener(() => {
  console.log("[ExamMonitor] Extension installed.");
  connectSocket();
});

// ── Service worker startup ────────────────────────────────────────────────────
connectSocket();
