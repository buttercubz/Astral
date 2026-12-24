import { createRoot } from "react-dom/client";
import { App } from "./astral/app.tsx";
import { desk } from "./astral/desk.ts";
import { inWindow, moveByTheTop, withoutBrowserMenu } from "./astral/window.tsx";

if (inWindow) {
  if (/Mac/.test(navigator.userAgent)) moveByTheTop(); // in the others it has a bar of its own
  withoutBrowserMenu();
}
desk.start();
createRoot(document.getElementById("app")!).render(<App />);
