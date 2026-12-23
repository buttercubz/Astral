/** Settings, and the shortcuts, whose list is adapted from OpenSource UI. */

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils.ts";
import { api, type Settings as All } from "./api.ts";
import { desk } from "./desk.ts";
import { Markdown } from "./markdown.tsx";
import { Button, Dialog, focus, useDesk, useSay } from "./ui.tsx";

const mac = /Mac|iPhone|iPad/.test(navigator.userAgent);
const command = mac ? "⌘" : "Ctrl";

function Choice<T extends string>({ label, value, options, onChoose }: {
  label: string;
  value: T;
  options: [T, string][];
  onChoose: (value: T) => void;
}) {
  return (
    <fieldset className="mt-5 first:mt-2">
      <legend className="mb-2 text-sm text-muted-foreground">{label}</legend>
      <div className="flex gap-1 rounded-xl bg-foreground/[0.05] p-1">
        {options.map(([id, name]) => (
          <label
            key={id}
            className="flex h-9 flex-1 cursor-pointer items-center justify-center rounded-lg px-2 text-center text-[15px] text-muted-foreground transition-colors has-checked:bg-popover has-checked:text-foreground has-checked:shadow-[0_1px_2px_rgb(0_0_0/0.12)] has-focus-visible:ring-2 has-focus-visible:ring-ring max-sm:h-11"
          >
            <input
              type="radio"
              name={label}
              checked={value === id}
              onChange={() => onChoose(id)}
              className="sr-only"
            />
            {name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Settings({ onClose, onInternet, onAdvanced }: {
  onClose: () => void;
  onInternet: () => void;
  onAdvanced: () => void;
}) {
  const say = useSay();
  const { settings, status } = useDesk();
  const shortcuts: [string, string[]][] = [
    [say("shortcutSearch"), [command, "K"]],
    [say("shortcutNew"), [command, mac ? "⇧" : "Shift", "O"]],
    [say("shortcutLine"), [mac ? "⇧" : "Shift", "↵"]],
    [say("shortcutStop"), ["Esc"]],
  ];
  return (
    <Dialog title={say("settings")} onClose={onClose}>
      <Choice<NonNullable<All["theme"]>>
        label={say("appearance")}
        value={settings.theme ?? "system"}
        options={[["system", say("system")], ["light", say("light")], ["dark", say("dark")]]}
        onChoose={(theme) => desk.configure({ theme })}
      />
      <Choice<NonNullable<All["language"]>>
        label={say("language")}
        value={settings.language ?? "system"}
        options={[["system", say("system")], ["es", say("spanish")], ["en", say("english")]]}
        onChoose={(language) => desk.configure({ language })}
      />
      <Choice<"on" | "off">
        label={say("sound")}
        value={settings.sound === false ? "off" : "on"}
        options={[["on", say("soundOn")], ["off", say("soundOff")]]}
        onChoose={(sound) => desk.configure({ sound: sound === "on" })}
      />
      <Choice<NonNullable<All["arrival"]>>
        label={say("arrival")}
        value={settings.arrival ?? "daily"}
        options={[["always", say("always")], ["daily", say("daily")], ["never", say("never")]]}
        onChoose={(arrival) => desk.configure({ arrival })}
      />
      <h3 className="mt-7 text-sm text-muted-foreground max-sm:hidden">{say("shortcuts")}</h3>
      <ul className="mt-1 max-sm:hidden">
        {shortcuts.map(([label, keys]) => (
          <li
            key={label}
            className="flex h-10 items-center justify-between border-b border-border last:border-0"
          >
            {label}
            <span className="flex gap-1">
              {keys.map((key) => (
                <kbd
                  key={key}
                  className="grid h-6 min-w-6 place-items-center rounded-md border border-border px-1.5 font-sans text-xs text-muted-foreground"
                >
                  {key}
                </kbd>
              ))}
            </span>
          </li>
        ))}
      </ul>
      {!!status?.problems.length && (
        <div className="mt-6 rounded-xl border border-border px-4 py-3">
          <p className="font-medium">{say("missing")}</p>
          <ul className="mt-1 text-sm text-muted-foreground">
            {status.problems.map((p) => <li key={p}>{p}</li>)}
          </ul>
        </div>
      )}
      <button
        type="button"
        onClick={onAdvanced}
        className={cn(
          "mt-6 -mb-3 flex h-11 w-full items-center justify-between rounded-xl border border-border px-4 text-left transition-colors hover:bg-foreground/[0.04]",
          focus,
        )}
      >
        {say("p_advanced")}
        <span className="text-sm text-muted-foreground max-sm:hidden">{say("p_advancedNote")}</span>
      </button>
      <button
        type="button"
        onClick={onInternet}
        className={cn(
          "mt-6 flex h-11 w-full items-center justify-between rounded-xl border border-border px-4 text-left transition-colors hover:bg-foreground/[0.04]",
          focus,
        )}
      >
        {say("internet")}
        <span className="text-sm text-muted-foreground">
          {say(!status?.web.signedIn ? "signIn" : status.web.credit ? "connected" : "noCreditShort")}
        </span>
      </button>
      <p className="mt-6 text-sm text-muted-foreground">
        {say("local")}{" "}
        <a
          href="/licenses.txt"
          target="_blank"
          rel="noreferrer"
          className={cn("rounded underline underline-offset-4 hover:text-foreground", focus)}
        >
          {say("licenses")}
        </a>
      </p>
    </Dialog>
  );
}

/** Starting the session is for the user: Astral only opens the page and looks whether it is done. */
export function Internet({ onClose }: { onClose: () => void }) {
  const say = useSay();
  const { status } = useDesk();
  const [late, setLate] = useState(false);
  const web = status?.web;
  const ready = web?.signedIn && web.credit;
  return (
    <Dialog title={say("webTitle")} onClose={onClose}>
      <p className="text-muted-foreground">
        {say(!web?.signedIn ? "webOff" : web.credit ? "webOn" : "noCreditText")}
      </p>
      {!ready && (
        <div className="mt-6 flex flex-wrap items-center gap-2">
          {!web?.signedIn && web?.url && (
            <a
              href={web.url}
              target="_blank"
              rel="noreferrer"
              className={cn(
                "flex h-10 items-center rounded-xl bg-foreground px-4 text-[15px] font-medium text-background hover:opacity-85 max-sm:h-11",
                focus,
              )}
            >
              {say("signIn")}
            </a>
          )}
          <Button onClick={async () => setLate(!await desk.lookForSession())}>
            {say(web?.signedIn ? "tryAgain" : "signedIn")}
          </Button>
        </div>
      )}
      {late && !web?.signedIn && (
        <p role="status" className="mt-3 text-sm text-muted-foreground">{say("notYet")}</p>
      )}
    </Dialog>
  );
}

export function SummaryOf({ file, onClose }: { file: string; onClose: () => void }) {
  const say = useSay();
  const [text, setText] = useState<string>();
  useEffect(() => {
    api.summary(file).then(setText, () => setText(`*${say("summaryGone")}*`));
  }, [file]);
  return (
    <Dialog title={say("summary")} onClose={onClose} wide>
      {text && <Markdown text={text} />}
      <p className="mt-6 text-sm text-muted-foreground">{say("summaryNote")}</p>
    </Dialog>
  );
}

export function Remove(
  { name, onClose, onConfirm }: { name: string; onClose: () => void; onConfirm: () => void },
) {
  const say = useSay();
  return (
    <Dialog title={say("removeTitle", { name })} onClose={onClose}>
      <p className="text-muted-foreground">{say("removeText")}</p>
      <div className="mt-6 flex justify-end gap-2">
        <Button onClick={onClose} data-first>{say("cancel")}</Button>
        <Button
          kind="danger"
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {say("remove")}
        </Button>
      </div>
    </Dialog>
  );
}
