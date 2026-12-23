// Before anything is painted, so that a dark page never flashes white. The rest of the page keeps it up to date.
(() => {
  const chosen = localStorage.getItem("astral-theme");
  const dark = chosen === "dark" || chosen !== "light" && matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
})();
