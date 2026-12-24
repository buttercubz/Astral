// Before anything is painted, so that a dark page never flashes white. The rest of the page keeps it up to date.
(() => {
  const chosen = localStorage.getItem("astral-theme");
  const dark = chosen === "dark" || chosen !== "light" && matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  // In a window of its own, the three buttons of the Mac are on top of the page, and it leaves them their place.
  if ("bindings" in globalThis && /Mac/.test(navigator.userAgent)) {
    document.documentElement.dataset.window = "";
  }
})();
