// The panes beside the chat. On wide screens the trace opens as a column to the right
// of the chat and the choice is remembered per browser. On narrower screens the
// conversations slide over from the left and the trace from the right, one at a time,
// over a scrim that closes them.

const DRAWERS = {
  sessions: { toggle: drawerToggleEl, open: "Hide conversations", closed: "Show conversations" },
  trace: { toggle: traceToggleEl, open: "Hide trace", closed: "Show trace" },
};
const TRACE_STORAGE_KEY = "vela47.trace";
const wideQuery = window.matchMedia("(min-width: 1101px)");

function labelDrawer(name, open) {
  const drawer = DRAWERS[name];
  drawer.toggle.setAttribute("aria-expanded", String(open));
  drawer.toggle.setAttribute("aria-label", open ? drawer.open : drawer.closed);
  drawer.toggle.title = open ? drawer.open : drawer.closed;
}

function openDrawer(name = "sessions") {
  closeDrawer();
  appEl.dataset.drawer = name;
  labelDrawer(name, true);
  scrimEl.hidden = false;
}

function closeDrawer() {
  delete appEl.dataset.drawer;
  scrimEl.hidden = true;
  for (const name of Object.keys(DRAWERS)) labelDrawer(name, name === "trace" && traceDocked());
}

function toggleDrawer(name) {
  if (appEl.dataset.drawer === name) closeDrawer();
  else openDrawer(name);
}

function traceDocked() {
  return wideQuery.matches && appEl.dataset.trace === "open";
}

function setTraceDocked(open, remember = true) {
  if (open) appEl.dataset.trace = "open";
  else delete appEl.dataset.trace;
  labelDrawer("trace", traceDocked());
  if (!remember) return;
  try { localStorage.setItem(TRACE_STORAGE_KEY, open ? "open" : "closed"); } catch { /* not saved */ }
}

// Remembered as a convenience only: without storage the trace starts closed each time.
function loadTraceChoice() {
  let saved = null;
  try { saved = localStorage.getItem(TRACE_STORAGE_KEY); } catch { /* no storage */ }
  setTraceDocked(saved === "open", false);
}

function toggleTrace() {
  if (wideQuery.matches) setTraceDocked(appEl.dataset.trace !== "open");
  else toggleDrawer("trace");
}

drawerToggleEl.addEventListener("click", () => toggleDrawer("sessions"));
traceToggleEl.addEventListener("click", toggleTrace);
scrimEl.addEventListener("click", closeDrawer);
wideQuery.addEventListener("change", closeDrawer);
loadTraceChoice();

// Brings the trace into view when the user asks to see one, as a column or a drawer.
function revealTrace() {
  if (wideQuery.matches) setTraceDocked(true);
  else openDrawer("trace");
}
