// Shared by both pages: theme toggle, top bar height, and the phone bottom sheet.

(() => {
  const root = document.documentElement;
  try { const t = localStorage.getItem("theme"); if (t) root.dataset.theme = t; } catch (e) {}
  document.getElementById("themeBtn").addEventListener("click", () => {
    const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    root.dataset.theme = dark ? "light" : "dark";
    try { localStorage.setItem("theme", root.dataset.theme); } catch (e) {}
  });
  const navH = () => root.style.setProperty("--nav-h", document.querySelector(".topbar").offsetHeight + "px");
  navH();
  window.addEventListener("resize", navH);
})();

const isMobile = () => !matchMedia("(min-width: 900px)").matches;
const app = document.getElementById("app");
const sheet = document.getElementById("sheet");
const sheetHead = document.getElementById("sheetHead");

function sheetOffsets() {
  const h = sheet.offsetHeight;
  return { peek: h - sheetHead.offsetHeight, half: Math.max(0, h - Math.round(app.offsetHeight * 0.52)), full: 0 };
}
// How much of the map the sheet covers at the bottom, in px.
function sheetCover() {
  if (!isMobile()) return 0;
  return sheet.offsetHeight - sheetOffsets()[sheet.dataset.state];
}
function setSheet(state) {
  sheet.dataset.state = state;
  sheet.style.transform = isMobile() ? `translateY(${sheetOffsets()[state]}px)` : "";
}
// Tapping something on the map on a phone: get the sheet out of the way so its popup shows.
function lowerSheet() { if (isMobile() && sheet.dataset.state !== "peek") setSheet("peek"); }

(function sheetDrag() {
  let startY = null, startOff = 0, moved = false;
  sheetHead.addEventListener("pointerdown", e => {
    if (!isMobile()) return;
    startY = e.clientY; startOff = sheetOffsets()[sheet.dataset.state]; moved = false;
    sheet.classList.add("dragging");
  });
  window.addEventListener("pointermove", e => {
    if (startY === null) return;
    const dy = e.clientY - startY;
    if (Math.abs(dy) > 6) moved = true;
    if (moved) sheet.style.transform = `translateY(${Math.max(0, startOff + dy)}px)`;
  });
  window.addEventListener("pointerup", e => {
    if (startY === null) return;
    sheet.classList.remove("dragging");
    const dy = e.clientY - startY;
    startY = null;
    if (!moved) return;   // a tap: let the button underneath handle it
    const o = sheetOffsets(), y = startOff + dy;
    const order = ["full", "half", "peek"];
    const nearest = order.reduce((a, b) => Math.abs(o[a] - y) < Math.abs(o[b] - y) ? a : b);
    // A quick flick moves one step in that direction even if it didn't travel far.
    const cur = order.indexOf(sheet.dataset.state);
    const next = Math.abs(dy) > 40 && nearest === sheet.dataset.state ? order[Math.min(2, Math.max(0, cur + (dy > 0 ? 1 : -1)))] : nearest;
    setSheet(next);
  });
  sheetHead.addEventListener("click", e => {
    if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; return; }
    if (e.target.closest("button, a, input")) return;
    setSheet(sheet.dataset.state === "peek" ? "half" : "peek");
  }, true);
  window.addEventListener("resize", () => setSheet(sheet.dataset.state));
})();
