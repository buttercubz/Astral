// deno-lint-ignore-file no-explicit-any
/**
 * In the window of the Mac, a key that the page has no use for goes on to the system, which makes the sound of what
 * cannot be done: with any letter while nothing is being written, and with Escape always. So the page takes the ones
 * that nobody uses, after everybody has seen them. What the engine does by itself stays: writing, moving through the
 * page, pressing buttons and the shortcuts with ⌘.
 *
 * It also goes inside of the artifacts, where the keys do not reach the interface. That is why it needs nothing from
 * outside and has no comments: see `page.ts`.
 *
 * - Letters and Enter are taken in their `keypress`, or a page that waits for it would never get it.
 * - Escape does what the engine would have done: it closes the last thing that is open.
 * - The last one to listen is always this one, because it is put again before each key.
 */
export function hush(page: any) {
  const { document } = page;
  let pressed: any = null;
  const writes =
    "textarea, input:not([type=button], [type=checkbox], [type=color], [type=file], [type=radio], [type=range], [type=reset], [type=submit])";
  const moves: Record<string, "x" | "y"> = {
    " ": "y",
    ArrowUp: "y",
    ArrowDown: "y",
    PageUp: "y",
    PageDown: "y",
    Home: "y",
    End: "y",
    ArrowLeft: "x",
    ArrowRight: "x",
  };
  const scrolls = (from: any, key: string) => {
    const down = moves[key] === "y", back = /^(ArrowUp|PageUp|Home)$/.test(key);
    const how = (one: unknown) => page.getComputedStyle(one)[down ? "overflowY" : "overflowX"];
    for (let one = from; one?.nodeType === 1; one = one.parentElement) {
      const most = down ? one.scrollHeight - one.clientHeight : one.scrollWidth - one.clientWidth;
      if (most < 1 || down && (back ? one.scrollTop <= 0 : one.scrollTop >= most - 1)) continue;
      if (one === document.scrollingElement) {
        return ![one, document.body].some((o) => o && /hidden|clip/.test(how(o)));
      }
      if (/auto|scroll/.test(how(one))) return true;
    }
    return false;
  };
  const uses = (e: any, on: any): boolean => {
    const { key } = e, axis = moves[key];
    if (key === "Tab") return true;
    if (/^F\d+$/.test(key)) return false;
    const goes = !!axis && [on, pressed, document.scrollingElement].some((one) => scrolls(one, key));
    if (on.isContentEditable || on.matches(writes)) {
      const at = on.selectionStart,
        onward = key === "ArrowRight" === (page.getComputedStyle(on).direction !== "rtl");
      const stuck = !e.shiftKey && moves[key] === "x" && at === on.selectionEnd;
      if (stuck && at != null && at === (onward ? on.value?.length : 0)) return false;
      return goes || e.shiftKey || !/^(Home|End|PageUp|PageDown)$/.test(key);
    }
    if (on.matches("audio, video")) return true;
    if (on.matches("select")) return !/^(Backspace|Delete|ArrowLeft|ArrowRight)$/.test(key);
    if (key === "Enter") return on.matches("button, a[href], summary, input");
    if (key === " " && on.matches("button, summary, input:not([type=range])")) return true;
    if (axis && key !== " " && on.matches("[type=range], [type=radio]")) return true;
    return goes || !!axis && e.shiftKey && page.getSelection()?.isCollapsed === false;
  };
  const leave = (e: any, on: any) => {
    if (document.fullscreenElement || on.matches("[type=search]") && on.value) return;
    e.preventDefault();
    const [over] = [...document.querySelectorAll("[popover]:popover-open")]
      .filter((one) => one.popover === "auto").reverse();
    if (over) return over.hidePopover();
    const [open] = [on.closest("dialog:modal"), ...[...document.querySelectorAll("dialog:modal")].reverse()]
      .filter(Boolean);
    if (open?.dispatchEvent(new page.Event("cancel", { cancelable: true }))) open.close();
  };
  const last = (e: any) => {
    if (e.defaultPrevented || e.metaKey || e.isComposing || e.keyCode === 229) return;
    const on = e.target?.matches ? e.target : document.documentElement;
    if (e.type === "keydown") {
      if (e.key === "Escape") return leave(e, on);
      if (!e.ctrlKey && !e.altKey && (e.key.length === 1 || e.key === "Enter")) return;
    }
    if (!uses(e, on)) e.preventDefault();
  };
  page.addEventListener("pointerdown", (e: any) => pressed = e.target, true);
  for (const type of ["keydown", "keypress"]) {
    page.addEventListener(type, () => {
      page.removeEventListener(type, last);
      page.addEventListener(type, last);
    }, true);
  }
}
