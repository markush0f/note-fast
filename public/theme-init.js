// Apply the cached appearance before the first paint. The workspace is authoritative.
try {
  const theme = localStorage.getItem("ntbk:theme");
  const resolved = theme === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = resolved;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", resolved === "dark" ? "#0a0a0a" : "#ffffff");
} catch {
  document.documentElement.dataset.theme = "dark";
}
