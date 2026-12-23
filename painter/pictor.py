#!/usr/bin/env python3
"""Paints for Astral, next to Ollama: FLUX.2 klein with mflux, which Ollama does not run.

    python3 pictor.py --model FOLDER [--port 8790] [--steps 4]

FOLDER has the weights (mflux-community/flux2-klein-4b-mflux-q8). It never goes to the internet for them, only listens
in this machine, and lets go of the memory when it is told to, or by itself after half an hour without work.

    GET  /status    {"ready", "loaded", "size", "busy"}
    GET  /machine   what this Mac is and how it is now. Astral asks here because Ollama does not say where it runs
    POST /paint     {"prompt", "width"?, "height"?, "seed"?, "steps"?, "images"?: [base64]}, answered line by line:
                    {"step": 0, "total": 4} ... {"image": base64 of a PNG, "seconds": 21.3} or {"error": "..."}
                    With images it changes them, and without a size the result is like the first one.
                    Closing the connection stops it at the next step.
    POST /unload    once nothing of it is left in memory
"""
import argparse, base64, binascii, gc, importlib.util, io, json, os, queue, random, re, subprocess, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MOST_BODY = 80 * 1024 * 1024
IDLE_SECONDS = 30 * 60


def machine():
    """Sizes in bytes. Models read it and may write it anywhere, so nothing here says whose Mac it is: neither names
    nor serial numbers nor addresses. What cannot be found out is left out."""
    def ask(*command):
        try:
            return subprocess.run(command, capture_output=True, text=True, timeout=3).stdout.strip()
        except (OSError, subprocess.SubprocessError):
            return ""

    def find(pattern, text):
        found = re.search(pattern, text)
        return found and found.group(1)

    sysctl = lambda name: ask("/usr/sbin/sysctl", "-n", name)
    pages, power = ask("/usr/bin/vm_stat"), ask("/usr/bin/pmset", "-g", "batt")
    # What is only kept in case it is needed again counts as available: "free" alone is always close to nothing.
    unused = sum(int(find(rf"Pages {kind}:\s+(\d+)", pages) or 0) for kind in ("free", "inactive", "speculative", "purgeable"))
    system, battery, disk = sysctl("kern.osproductversion"), find(r"(\d+)%", power), os.statvfs(os.path.expanduser("~"))
    known = dict(
        model=find(r'"product-name" = <"([^"]+)">', ask("/usr/sbin/ioreg", "-r", "-d", "1", "-n", "product")),
        chip=sysctl("machdep.cpu.brand_string") or None,
        system=f"macOS {system}" if system else None,
        memory=int(sysctl("hw.memsize") or 0) or None,
        available=unused * int(find(r"page size of (\d+)", pages) or 0) or None,
        disk=disk.f_bavail * disk.f_frsize,
        battery=int(battery) if battery else None,
        plugged="'AC Power'" in power if power else None,
    )
    return {name: value for name, value in known.items() if value is not None}


class Cancelled(Exception):
    pass


class Flux:
    """The model itself. MLX wants everything to be done in the same thread, so only `work` touches it."""

    def __init__(self, folder):
        self.folder, self.model, self.step = folder, None, None

    def ready(self):
        return os.path.isdir(self.folder) and importlib.util.find_spec("mflux") is not None

    def load(self):
        if self.model is None:
            os.environ["HF_HUB_OFFLINE"] = "1"
            import mlx.core as mx
            from mflux.models.flux2.variants.txt2img.flux2_klein import Flux2Klein
            # In 16 bits it looks the same and takes 22 seconds instead of 29.
            self.model = Flux2Klein(model_path=self.folder, compute_precision=mx.float16)
            self.model.callbacks.register(self)

    def paint(self, job, step):
        from mflux.models.flux2.variants.edit.flux2_klein_edit import Flux2KleinEdit
        from mflux.models.flux2.variants.txt2img.flux2_klein import Flux2Klein
        from mflux.utils.exceptions import StopImageGenerationException
        self.load()
        self.step = step
        try:
            with tempfile.TemporaryDirectory() as folder:
                paths = []
                for i, image in enumerate(job["images"]):
                    paths.append(os.path.join(folder, str(i)))
                    with open(paths[-1], "wb") as f:
                        f.write(image)
                width, height = job["width"], job["height"]
                if not width:
                    from mflux.utils.image_util import ImageUtil
                    width, height = like(*ImageUtil.load_image(paths[0]).size)    # already turned, if it is a photo
                # Both begin the same way and differ only in how they paint. Changing one for the other is free, while
                # having the two would take the memory twice.
                self.model.__class__ = Flux2KleinEdit if paths else Flux2Klein
                result = self.model.generate_image(seed=job["seed"], prompt=job["prompt"], num_inference_steps=job["steps"],
                                                   width=width, height=height, **({"image_paths": paths} if paths else {}))
            out = io.BytesIO()
            result.image.save(out, "PNG")
            return out.getvalue()
        except StopImageGenerationException:
            raise Cancelled
        finally:
            self.step = None
            import mlx.core as mx
            mx.clear_cache()

    def call_in_loop(self, t, seed, prompt, latents, config, time_steps):
        """mflux calls it in each step, before doing the work: until it is evaluated, the step is only a plan."""
        import mlx.core as mx
        mx.eval(latents)
        try:
            self.step(t + 1, config.num_inference_steps)
        except Cancelled:
            raise KeyboardInterrupt    # what mflux understands as stopping between two steps

    def unload(self):
        if self.model is not None:
            import mlx.core as mx
            self.model = None
            gc.collect()
            mx.clear_cache()

    def size(self):
        if self.model is None:
            return 0
        import mlx.core as mx
        return mx.get_active_memory() + mx.get_cache_memory()


class Pretended:
    """To try the rest without a model: a flat color that depends on what is asked."""

    def __init__(self, seconds=0.05):
        self.loaded, self.seconds = False, seconds

    def ready(self):
        return True

    def paint(self, job, step):
        import struct, zlib
        self.loaded = True
        for i in range(job["steps"]):
            time.sleep(self.seconds)
            step(i + 1, job["steps"])
        w, h = job["width"] or 1024, job["height"] or 1024
        color = bytes(zlib.crc32(job["prompt"].encode()) >> s & 255 for s in (0, 8, 16))
        part = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
        return b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + part(b"IDAT", zlib.compress((b"\0" + color * w) * h)) + part(b"IEND", b"")

    def unload(self):
        self.loaded = False

    def size(self):
        return 8_600_000_000 if self.loaded else 0


class Studio:
    """One thing at a time, in the thread that calls `work`."""

    def __init__(self, engine, idle=IDLE_SECONDS):
        self.engine, self.idle = engine, idle
        self.orders, self.size, self.busy = queue.Queue(), 0, False

    def ask(self, kind, job=None):
        order = dict(kind=kind, job=job, news=queue.Queue(), stop=threading.Event())
        self.orders.put(order)
        return order

    def work(self):
        while True:
            try:
                order = self.orders.get(timeout=self.idle)
            except queue.Empty:
                self.engine.unload()
                self.size = 0
                continue
            if order is None:
                return
            self.busy = True
            try:
                self.do(order)
            finally:
                self.size, self.busy = self.engine.size(), False
                order["news"].put(None)

    def do(self, order):
        news, stop = order["news"], order["stop"]
        if order["kind"] == "unload":
            return self.engine.unload()

        def step(done, total):
            if stop.is_set():
                raise Cancelled
            news.put(dict(step=done, total=total))
        try:
            started = time.time()
            step(0, order["job"]["steps"])
            image = self.engine.paint(order["job"], step)
            news.put(dict(image=base64.b64encode(image).decode(), seconds=round(time.time() - started, 1)))
        except Cancelled:
            pass
        except Exception as error:      # whatever it is, the next one has to find the door open
            print(f"{type(error).__name__}: {error}", file=sys.stderr, flush=True)
            news.put(dict(error=f"{type(error).__name__}: {error}"))


def like(width, height):
    """A size it can paint, with about the same proportions."""
    scale = (1024 * 1024 / (width * height)) ** 0.5
    return tuple(max(256, min(1536, round(side * scale / 16) * 16)) for side in (width, height))


def check(body, steps):
    """What is asked for, or ValueError with what is wrong."""
    prompt = body.get("prompt")
    if not isinstance(prompt, str) or not prompt.strip():
        raise ValueError("'prompt' is missing")
    job = dict(prompt=prompt.strip()[:4000])
    images = body.get("images") or []
    side = None if images and not body.get("width") and not body.get("height") else 1024
    for name, usual, least, most in (("width", side, 256, 1536), ("height", side, 256, 1536), ("steps", steps, 1, 50)):
        value = job[name] = body.get(name) or usual
        if value is None:
            continue
        if not isinstance(value, int) or not least <= value <= most:
            raise ValueError(f"'{name}' has to be between {least} and {most}")
    if (job["width"] or 0) % 16 or (job["height"] or 0) % 16:
        raise ValueError("'width' and 'height' have to be multiples of 16")
    seed = body.get("seed")
    job["seed"] = seed if isinstance(seed, int) and 0 <= seed < 2**32 else random.randrange(2**32)
    if not isinstance(images, list) or len(images) > 4:
        raise ValueError("'images' can have up to 4")
    try:
        job["images"] = [base64.b64decode(i, validate=True) for i in images]
    except (binascii.Error, TypeError, ValueError):
        raise ValueError("'images' are not in base64")
    return job


def handler(studio, steps, port):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass        # what is asked for stays between Astral and the user

        def answer(self, status, body):
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def allowed(self):
            """Any web page can try to call this machine. A browser always says where it comes from; Astral does not."""
            host = (self.headers.get("Host") or "").rsplit(":", 1)[0]
            if self.headers.get("Origin") or host not in ("127.0.0.1", "localhost"):
                self.answer(403, dict(error="only Astral can use this"))
                return False
            return True

        def do_GET(self):
            if not self.allowed():
                return
            if self.path == "/machine":
                return self.answer(200, machine())
            if self.path != "/status":
                return self.answer(404, dict(error="there is only /status, /machine, /paint and /unload"))
            self.answer(200, dict(ready=studio.engine.ready(), loaded=studio.size > 0, size=studio.size, busy=studio.busy))

        def do_POST(self):
            if not self.allowed():
                return
            size = int(self.headers.get("Content-Length") or 0)
            if size > MOST_BODY:
                return self.answer(413, dict(error="too big"))
            raw = self.rfile.read(size)
            if self.path == "/unload":
                studio.ask("unload")["news"].get()
                return self.answer(200, dict(loaded=False))
            if self.path != "/paint":
                return self.answer(404, dict(error="there is only /status, /machine, /paint and /unload"))
            try:
                body = json.loads(raw)
                job = check(body if isinstance(body, dict) else {}, steps)
            except ValueError as error:
                return self.answer(400, dict(error=str(error)))
            self.paint(job)

        def paint(self, job):
            order = studio.ask("paint", job)
            try:
                self.send_response(200)
                self.send_header("Content-Type", "application/x-ndjson")
                self.send_header("Connection", "close")
                self.end_headers()
                while True:
                    try:
                        news = order["news"].get(timeout=1)
                    except queue.Empty:
                        news = {}       # still here: it is also how it finds out that the other side has left
                    if news is None:
                        return
                    self.wfile.write(json.dumps(news).encode() + b"\n")
                    self.wfile.flush()
            except OSError:
                order["stop"].set()
    return Handler


def serve(engine, port, steps=4, idle=IDLE_SECONDS):
    """Listens in other threads. The caller has to call `work`, because MLX does not like changing threads."""
    studio = Studio(engine, idle)
    server = ThreadingHTTPServer(("127.0.0.1", port), handler(studio, steps, port))
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return studio, server


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="Paints for Astral")
    p.add_argument("--model", help="the folder with the weights")
    p.add_argument("--port", type=int, default=8790)
    p.add_argument("--steps", type=int, default=4)
    p.add_argument("--pretend", action="store_true", help="without a model, to try the rest")
    o = p.parse_args()
    if not o.model and not o.pretend:
        p.error("--model is missing")
    engine = Pretended(1) if o.pretend else Flux(os.path.expanduser(o.model))
    if not engine.ready():
        sys.exit("The weights or mflux are not there")
    studio, server = serve(engine, o.port, o.steps)
    print(f"listening on 127.0.0.1:{server.server_port}", flush=True)
    try:
        studio.work()
    except KeyboardInterrupt:
        pass
