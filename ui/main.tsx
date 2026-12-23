import { createRoot } from "react-dom/client";
import { App } from "./astral/app.tsx";
import { desk } from "./astral/desk.ts";

desk.start();
createRoot(document.getElementById("app")!).render(<App />);
