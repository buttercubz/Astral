import { useEffect, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./astral/app.tsx";
import { desk } from "./astral/desk.ts";
import { has, languageOf, learn } from "./astral/strings.ts";
import { inWindow, moveByTheTop, onMac, withoutBrowserMenu } from "./astral/window.tsx";
import { hush } from "../src/artifacts/hush.ts";

const language = () => languageOf(desk.get().settings.language);

/**
 * The page with the words of its language. They are a file apart, and almost always they are here before anything is
 * drawn. When they come later, because the language was chosen in another window or the file was slow, what was drawn in
 * English is drawn again from the beginning: the words are read as each thing is drawn, and nothing else would say them
 * all again.
 */
function Root() {
  const wanted = useSyncExternalStore(desk.subscribe, language);
  const [late, setLate] = useState(0);
  useEffect(() => {
    if (has(wanted)) return;
    let gone = false, timer: ReturnType<typeof setTimeout> | undefined;
    // A phone behind a tunnel loses a request now and then: it is asked for again.
    const bring = () =>
      learn(wanted).then(() => gone || setLate((n) => n + 1), () => {
        if (!gone) timer = setTimeout(bring, 3_000);
      });
    bring();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [wanted]);
  return <App key={late} />;
}

if (inWindow) {
  if (onMac) {
    moveByTheTop(); // in the others it has a bar of its own
    hush(globalThis);
  }
  withoutBrowserMenu();
}
desk.start();
// The words of the language it was left in, before anything is drawn: otherwise it would be in English for a moment. Not
// for ever: a page in English is better than no page.
await Promise.race([learn(language()).catch(() => {}), new Promise((done) => setTimeout(done, 2_000))]);
createRoot(document.getElementById("app")!).render(<Root />);
