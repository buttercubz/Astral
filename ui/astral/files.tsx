/** The files of a conversation: what was attached and what the models wrote. */

import {
  Download,
  FileAudio,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Image as ImageIcon,
  type LucideIcon,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { CodeBlock } from "@/components/agents/code-block.tsx";
import { Drawer } from "@/components/motion/drawer.tsx";
import { FileTree, FileTreeFile, FileTreeFolder } from "@/components/motion/file-tree.tsx";
import { useImageViewer } from "@/components/motion/morphing-lightbox.tsx";
import { cn } from "@/lib/utils.ts";
import { api, isFilm, isPicture, type StoredFile, urlOf } from "./api.ts";
import { Gallery, save } from "./gallery.tsx";
import { Clip } from "./video.tsx";
import { Markdown } from "./markdown.tsx";
import { PdfReader } from "./reader.tsx";
import { Button, Dialog, focus, IconButton, number, useSay } from "./ui.tsx";
import { inWindow } from "./window.tsx";

const extension = (name: string) => name.split(".").pop()!.toLowerCase();
export const sizeOf = (bytes: number) =>
  bytes < 1_000_000 ? `${number(Math.max(1, bytes / 1000))} KB` : `${number(bytes / 1e6, 1)} MB`;

type Kind = "images" | "videos" | "documents" | "sheets" | "audio" | "code";
const KINDS: Record<Kind, { icon: LucideIcon; is: (name: string) => boolean }> = {
  images: { icon: ImageIcon, is: isPicture },
  videos: { icon: FileVideo, is: isFilm },
  documents: { icon: FileText, is: (name) => /^(pdf|docx|md|txt|rtf|tex)$/.test(extension(name)) },
  sheets: { icon: FileSpreadsheet, is: (name) => /^(csv|tsv|xlsx)$/.test(extension(name)) },
  audio: { icon: FileAudio, is: (name) => /^(mp3|wav|m4a|aac|ogg|flac)$/.test(extension(name)) },
  // Whatever is left can be read as text.
  code: { icon: FileCode2, is: () => true },
};
const kindOf = (name: string) => (Object.keys(KINDS) as Kind[]).find((k) => KINDS[k].is(name))!;

export function FileIcon({ name, className }: { name: string; className?: string }) {
  const Icon = KINDS[kindOf(name)].icon;
  return (
    <Icon
      strokeWidth={1.75}
      aria-hidden="true"
      className={cn("size-[18px] shrink-0 text-muted-foreground", className)}
    />
  );
}

/** A file that opens when it is pressed and can be downloaded. */
export function FileCard({ file, note }: { file: StoredFile; note?: string }) {
  const say = useSay();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex max-w-full items-center rounded-xl border border-border">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "flex min-h-13 min-w-0 flex-1 items-center gap-3 rounded-s-xl py-2 pe-2 ps-3.5 text-start transition-colors hover:bg-foreground/[0.04]",
          focus,
        )}
      >
        <FileIcon name={file.name} />
        <span className="min-w-0">
          <span className="block truncate text-[15px]">{file.name}</span>
          <span className="block text-sm text-muted-foreground">
            {note ? `${note}, ` : ""}
            {sizeOf(file.size)}
          </span>
        </span>
      </button>
      <a
        href={urlOf(file, true)}
        download={file.name}
        onClick={(e) => {
          if (!inWindow) return;
          e.preventDefault();
          save(file);
        }}
        aria-label={say("download", { name: file.name })}
        title={say("download", { name: file.name })}
        className={cn(
          "grid size-13 shrink-0 place-items-center rounded-e-xl text-muted-foreground transition-colors hover:bg-foreground/[0.04] hover:text-foreground",
          focus,
        )}
      >
        <Download strokeWidth={1.75} className="size-[18px]" />
      </a>
      {open && <Preview file={file} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** How much of a text is shown, in letters. */
const SHOWN = 200_000;

function Preview({ file, onClose }: { file: StoredFile; onClose: () => void }) {
  const say = useSay();
  const kind = extension(file.name);
  const readable = !["images", "videos", "audio"].includes(kindOf(file.name)) &&
    !/^(pdf|docx|xlsx)$/.test(kind);
  const [text, setText] = useState<string>();
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    if (!readable) return;
    // Only what is going to be shown, and a file may have 100 MB. No letter takes more than three bytes for each place
    // it has in a text. A Markdown one is shown whole.
    const part = kind === "md" ? undefined : { range: `bytes=0-${SHOWN * 3 + 8}` };
    fetch(urlOf(file), { headers: part }).then((r) => {
      if (r.status === 416) return ""; // an empty one has no part to give
      if (!r.ok) throw new Error(r.statusText);
      return r.text();
    }).then(setText, () => setBroken(true));
  }, [file.id]);
  if (kind === "pdf") {
    return (
      <PdfReader
        name={file.name}
        load={() => api.document(file.id)}
        onSave={() => save(file)}
        onClose={onClose}
      />
    );
  }
  return (
    <Dialog title={file.name} onClose={onClose} wide>
      {isPicture(file.name) && (
        <img src={urlOf(file)} alt={file.name} className="mx-auto max-h-[70dvh] rounded-xl" />
      )}
      {isFilm(file.name) && <Clip file={file} />}
      {broken && <p role="alert" className="text-destructive">{say("unreadable", { name: file.name })}</p>}
      {text !== undefined && (kind === "md"
        ? <Markdown text={text} />
        : <CodeBlock code={text.slice(0, SHOWN)} language={kind} maxHeight={560} wrap={kind === "txt"} />)}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Button kind="main" onClick={() => save(file)}>
          <Download strokeWidth={1.75} className="me-2 inline size-4" />
          {say("save")}
        </Button>
        <p className="ms-1 text-sm text-muted-foreground">
          {file.origin && `${say(file.origin === "astral" ? "byAstral" : "byYou")}, `}
          {sizeOf(file.size)}
        </p>
      </div>
    </Dialog>
  );
}

export function Files({ talk, open, onOpenChange }: {
  talk: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const say = useSay();
  const [files, setFiles] = useState<StoredFile[]>();
  // Leaving at the same time, the viewer and the drawer wait for each other for ever. So here they just go.
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (open) api.files(talk).then(setFiles, () => setFiles([]));
  }, [talk, open]);
  const pictures = useMemo(() => files?.filter((f) => isPicture(f.name)) ?? [], [files]);
  return (
    <Gallery
      key={round}
      files={pictures}
      onEdit={() => {
        onOpenChange(false);
        setRound(round + 1);
      }}
    >
      <Drawer
        open={open}
        onOpenChange={onOpenChange}
        // At the end of the line, which in Arabic is on the left.
        side={document.documentElement.dir === "rtl" ? "left" : "right"}
        ariaLabel={say("files")}
        className="astral-menu w-[min(26rem,92vw)] gap-3 p-5"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl">{say("files")}</h2>
          <IconButton label={say("close")} onClick={() => onOpenChange(false)}>
            <X strokeWidth={1.75} />
          </IconButton>
        </div>
        {files && !files.length && <p className="text-muted-foreground">{say("noFiles")}</p>}
        {!!files?.length && <Tree files={files} />}
      </Drawer>
    </Gallery>
  );
}

/** By what they are, on beUI's file tree. There is only a folder when there is something in it. */
function Tree({ files }: { files: StoredFile[] }) {
  const say = useSay();
  const { images, value, select } = useImageViewer();
  const [closed, setClosed] = useState<Kind[]>([]);
  const [open, setOpen] = useState<StoredFile | null>(null);
  const folders = (Object.keys(KINDS) as Kind[]).map((kind) => ({
    kind,
    own: files.filter((f) => kindOf(f.name) === kind).toReversed(),
  })).filter(({ own }) => own.length);
  return (
    <>
      <FileTree
        value={value ?? open?.id ?? null}
        expandedIds={folders.map((f) => f.kind).filter((k) => !closed.includes(k))}
        onExpandedChange={(ids) => setClosed(folders.map((f) => f.kind).filter((k) => !ids.includes(k)))}
        onValueChange={(id) => {
          const file = files.find((f) => f.id === id);
          if (!file) return; // a folder
          if (images.some((i) => i.id === id)) select(id);
          else setOpen(file);
        }}
        className="-mx-2 min-h-0 overflow-y-auto pb-2 [scrollbar-width:thin]"
        classNames={{
          item: "h-10 rounded-lg text-[15px] max-sm:h-11",
          icon: "size-5",
          label: "tabular-nums",
        }}
      >
        {folders.map(({ kind, own }) => (
          <FileTreeFolder key={kind} value={kind} name={`${say(kind)} (${own.length})`}>
            {own.map((f) => (
              <FileTreeFile
                key={f.id}
                value={f.id}
                name={f.name}
                icon={isPicture(f.name)
                  ? <img src={urlOf(f)} alt="" className="size-5 max-w-none rounded object-cover" />
                  : <FileIcon name={f.name} className="size-4" />}
              />
            ))}
          </FileTreeFolder>
        ))}
      </FileTree>
      {open && <Preview file={open} onClose={() => setOpen(null)} />}
    </>
  );
}
