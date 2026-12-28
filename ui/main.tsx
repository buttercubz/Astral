import { createRoot } from "react-dom/client";
import { App } from "./astral/app.tsx";
import { desk } from "./astral/desk.ts";
import { inWindow, moveByTheTop, onMac, withoutBrowserMenu } from "./astral/window.tsx";
import { hush } from "../src/artifacts/hush.ts";

if (inWindow) {
  if (onMac) {
    moveByTheTop(); // in the others it has a bar of its own
    hush(globalThis);
  }
  withoutBrowserMenu();
}
desk.start();
createRoot(document.getElementById("app")!).render(<App />);
