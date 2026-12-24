#!/usr/bin/env python3
"""Paints for Astral, next to Ollama: FLUX.2 klein and FLUX 3 Image Klein with mflux, which Ollama does not run.

    python3 pictor.py [--flux2 FOLDER] [--flux3 FOLDER] [--port 8790]

Each FOLDER has the weights of a model, or will have them once it is downloaded. It only goes to the internet for that,
when it is asked to, and only for the two versions that were tried. It only listens in this machine, and keeps nothing
in memory between two pictures.

    GET  /status    {"ready", "loaded", "size", "busy", "models": ["flux2", "flux3"]}
    GET  /machine   what this Mac is and how it is now. Astral asks here because Ollama does not say where it runs
    POST /paint     {"prompt", "model"?, "width"?, "height"?, "side"?, "seed"?, "steps"?, "images"?: [base64]},
                    answered line by line:
                    {"step": 0, "total": 4} ... {"image": base64 of a PNG, "seconds": 21.3} or {"error": "..."}
                    With images it changes them, and without a size the result is like the first one, with as many
                    pixels as a square of "side", which is 1024 if nothing is said.
                    Closing the connection stops it at the next step.
    POST /unload    once nothing of it is left in memory

    GET  /models    {"flux3": {"installed", "size", "license", "terms", "accept", "downloading", "got", "problem"}, ...}
                    "got" is what is already here of a download, also of one that was left half way
    POST /download  {"model", "accept"?}. It answers at once and goes on by itself: /models tells how it goes. The ones
                    with "accept" have a license to be read before, and need "accept": true
    POST /cancel    {"model"}. What is already here is kept, and /download goes on from there
    POST /delete    {"model"}. Also what is half way. If something is being painted, it waits
"""
import argparse, base64, binascii, gc, hashlib, importlib.util, io, json, os, queue, random, re, shutil, ssl, subprocess, sys, tempfile, threading, time
import urllib.error, urllib.parse, urllib.request
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MOST_BODY = 80 * 1024 * 1024
# FLUX 3 comes with 16 steps. With 8 it takes half the time, and only the words in the picture get a bit worse.
MODELS = dict(
    flux2=dict(repo="mflux-community/flux2-klein-4b-mflux-q8", version="755dc213d6767d4a4eae9291dd3f6e829454177e",
               size=8_569_657_503, steps=4, license="Apache 2.0", terms="https://www.apache.org/licenses/LICENSE-2.0", accept=False),
    flux3=dict(repo="mflux-community/flux-3-image-klein-mflux-q8", version="7e46237dea3999a9792959f5e000aeb1b9f9e7df",
               size=9_918_473_924, steps=8, license="FLUX Kommunity License", terms="https://huggingface.co/black-forest-labs/flux-3-image-klein", accept=True),
)
PARTS = ("text_encoder", "transformer", "vae")
SPARE_BYTES = 5_000_000_000         # what has to be left free in the disk after a download
KEPT_BYTES = 250_000_000            # what MLX may keep between two steps: more takes memory and does not go faster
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


class Refused(Exception):
    """What was asked for cannot be done. `code` is for Astral, that says it in the language of the user."""
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status, self.code = status, code


class Hub:
    """Hugging Face, without an account."""
    address = "https://huggingface.co"

    def get(self, path, start=0):
        try:
            import certifi      # it comes with mflux. Not every Python finds the certificates of the system
            context = ssl.create_default_context(cafile=certifi.where())
        except ImportError:
            context = None
        headers = {"User-Agent": "pictor", **({"Range": f"bytes={start}-"} if start else {})}
        return urllib.request.urlopen(urllib.request.Request(self.address + path, headers=headers), timeout=30, context=context)

    def files(self, name):
        """The path, the size and, of the big ones, the checksum."""
        repo, version = MODELS[name]["repo"], MODELS[name]["version"]
        with self.get(f"/api/models/{repo}/tree/{version}?recursive=true") as answer:
            return [(f["path"], f["size"], (f.get("lfs") or {}).get("oid")) for f in json.load(answer) if f["type"] == "file"]

    def read(self, name, path, start):
        return self.get(f"/{MODELS[name]['repo']}/resolve/{MODELS[name]['version']}/{urllib.parse.quote(path)}", start)


class Weights:
    """The files of the models: whether they are here, bringing them and throwing them away.

    They come to a folder next to the final one and move when everything is there and checked, so a model that is half
    way never looks like one that works."""
    patience = 3        # seconds, and longer each time

    def __init__(self, folders, hub=None):
        self.folders = {name: os.path.realpath(os.path.expanduser(folder)) for name, folder in folders.items()}
        self.hub = hub or Hub()
        self.lock, self.stop, self.thread = threading.Lock(), threading.Event(), None
        self.current, self.got, self.problems = None, 0, {}

    def complete(self, name):
        try:
            for part in PARTS:
                folder = os.path.join(self.folders[name], part)
                with open(os.path.join(folder, "model.safetensors.index.json")) as f:
                    if not all(os.path.isfile(os.path.join(folder, file)) for file in set(json.load(f)["weight_map"].values())):
                        return False
            return True
        except (OSError, ValueError, KeyError):
            return False

    def installed(self):
        return [name for name in self.folders if self.complete(name)]

    def about(self):
        here = self.installed()
        return {name: dict(installed=name in here, downloading=name == self.current, problem=self.problems.get(name),
                           got=0 if name in here else self.got if name == self.current else weight(self.folders[name] + ".part"),
                           **{k: MODELS[name][k] for k in ("size", "license", "terms", "accept")}) for name in self.folders}

    def fetch(self, name, accept=False):
        with self.lock:
            if self.current == name or self.complete(name):
                return
            if self.current:
                raise Refused(409, "busy", f"{self.current} is being downloaded")
            if MODELS[name]["accept"] and accept is not True:
                raise Refused(400, "license", f"The license has to be accepted first: {MODELS[name]['terms']}")
            part = self.folders[name] + ".part"
            os.makedirs(part, exist_ok=True)
            got = weight(part)
            if shutil.disk_usage(part).free < MODELS[name]["size"] - got + SPARE_BYTES:
                if not got:
                    os.rmdir(part)
                raise Refused(507, "no_space", "There is not enough room in the disk")
            self.stop.clear()
            self.problems.pop(name, None)
            self.current, self.got = name, got
            self.thread = threading.Thread(target=self.bring, args=(name, part), daemon=True)
            self.thread.start()

    def bring(self, name, part):
        try:
            files = self.keep_trying(lambda: self.hub.files(name))
            for path, size, checksum in files:
                self.file(name, part, path, size, checksum)
            for entry in os.listdir(part):
                goes = os.path.join(self.folders[name], entry)
                os.makedirs(self.folders[name], exist_ok=True)
                remove(goes)
                os.replace(os.path.join(part, entry), goes)
            os.rmdir(part)
        except Cancelled:
            pass
        except Exception as error:
            print(f"{type(error).__name__}: {error}", file=sys.stderr, flush=True)
            full = isinstance(error, OSError) and error.errno == 28
            self.problems[name] = "no_space" if full else "damaged" if isinstance(error, ValueError) else "no_internet"
        finally:
            self.current = None

    def file(self, name, part, path, size, checksum):
        goes = os.path.join(part, path)
        if not os.path.realpath(goes).startswith(os.path.realpath(part) + os.sep):
            raise ValueError(f"{path} would go somewhere else")
        os.makedirs(os.path.dirname(goes), exist_ok=True)

        def more():
            have = os.path.getsize(goes) if os.path.exists(goes) else 0
            if have == size and have:
                return
            with self.hub.read(name, path, have if have < size else 0) as answer, open(goes, "ab") as f:
                if have and (have > size or answer.status != 206):      # it begins again
                    f.truncate(0)
                    self.got -= have
                while chunk := answer.read(1 << 20):
                    if self.stop.is_set():
                        raise Cancelled
                    f.write(chunk)
                    self.got += len(chunk)
            if os.path.getsize(goes) != size:
                raise ConnectionError(f"{path} has been cut")
        self.keep_trying(more)
        if checksum:
            found = hashlib.sha256()
            with open(goes, "rb") as f:
                while chunk := f.read(1 << 22):
                    if self.stop.is_set():
                        raise Cancelled
                    found.update(chunk)
            if found.hexdigest() != checksum:
                os.remove(goes)
                raise ValueError(f"{path} is not what it should be")

    def keep_trying(self, what):
        """The internet comes and goes, and the Mac may fall asleep. While something arrives, it goes on."""
        failed, before = 0, self.got
        while True:
            try:
                return what()
            except (OSError, http.client.HTTPException) as error:
                if getattr(error, "errno", None) == 28:
                    raise
                failed, before = 1 if self.got > before else failed + 1, self.got
                if failed == 6:
                    raise
                if self.stop.wait(self.patience * failed):
                    raise Cancelled

    def cancel(self, name):
        if self.current == name:
            self.stop.set()
            self.thread.join()

    def forget(self, name):
        """Only what is of the model: if there is something else in its folder, it stays. And if there is no model in it,
        as when Pictor is started with the wrong folder, nothing is touched."""
        self.cancel(name)
        self.problems.pop(name, None)
        remove(self.folders[name] + ".part")
        parts = [p for p in PARTS if os.path.isfile(os.path.join(self.folders[name], p, "model.safetensors.index.json"))]
        # In the cache of Hugging Face this folder only has links, and what takes the space is in another one next to it.
        blobs = os.path.normpath(os.path.join(self.folders[name], "..", "..", "blobs"))
        for part in ("tokenizer", *parts) if parts else ():
            for where, _, files in os.walk(os.path.join(self.folders[name], part)):
                for target in {os.path.realpath(os.path.join(where, file)) for file in files}:
                    if os.path.dirname(target) == blobs:
                        remove(target)
        for entry in ("tokenizer", ".cache", "README.md", "manifest.json", ".gitattributes", *parts) if parts else ():
            remove(os.path.join(self.folders[name], entry))
        try:
            os.rmdir(self.folders[name])
        except OSError:
            pass


def weight(folder):
    return sum(os.path.getsize(os.path.join(where, file)) for where, _, files in os.walk(folder) for file in files)


def remove(path):
    if os.path.isdir(path) and not os.path.islink(path):
        shutil.rmtree(path)
    elif os.path.lexists(path):
        os.remove(path)


class Flux:
    """The models themselves. MLX wants everything to be done in the same thread, so only `work` touches them.

    A picture needs three parts, one after the other: who reads the prompt, who paints and who turns the result into
    pixels. Each one leaves before the next comes, so the most it takes is the biggest of them and not the sum."""

    def __init__(self, folders):
        self.folders, self.model, self.step = folders, None, None

    def load(self, name, edits):
        os.environ["HF_HUB_OFFLINE"] = "1"
        import mlx.core as mx
        mx.set_cache_limit(KEPT_BYTES)
        if name == "flux3":
            from mflux.models.flux3.variants import Flux3Klein as New, Flux3KleinEdit as Change
        else:
            from mflux.models.flux2.variants.edit.flux2_klein_edit import Flux2KleinEdit as Change
            from mflux.models.flux2.variants.txt2img.flux2_klein import Flux2Klein as New
        # In 16 bits it looks the same, and in an M1 or M2 it is a quarter faster. Nothing is read from the disk yet.
        self.model = (Change if edits else New)(model_path=self.folders[name], compute_precision=mx.float16)
        self.model.callbacks.register(self)

    def read(self, name, prompt):
        """The first part, which leaves at the end."""
        import mlx.core as mx
        if name == "flux3":
            mx.eval(self.model._encode_prompt(prompt))      # it keeps it, and finds it later
        else:
            known = self.model._encode_prompt_pair(prompt=prompt, negative_prompt=None, guidance=1.0)
            mx.eval(known[:2])
            self.model._encode_prompt_pair = lambda **_: known
        self.leaves("text_encoder")

    def leaves(self, part):
        import mlx.core as mx
        setattr(self.model, part, None)
        gc.collect()
        mx.clear_cache()

    def paint(self, job, step):
        from mflux.utils.exceptions import StopImageGenerationException
        self.step = step
        try:
            with tempfile.TemporaryDirectory() as folder:
                paths, width, height, side = [], job["width"], job["height"], job["side"]
                for i, image in enumerate(job["images"]):
                    picture = smaller(image, width * height if width else side * side)
                    paths.append(os.path.join(folder, f"{i}.png"))
                    picture.save(paths[-1])
                    if not width:
                        width, height = like(*picture.size, side)
                self.load(job["model"], bool(paths))
                self.read(job["model"], job["prompt"])
                result = self.model.generate_image(seed=job["seed"], prompt=job["prompt"], num_inference_steps=job["steps"],
                                                   width=width, height=height, **({"image_paths": paths} if paths else {}))
            out = io.BytesIO()
            result.image.save(out, "PNG")
            return out.getvalue()
        except StopImageGenerationException:
            raise Cancelled
        finally:
            self.step = None
            self.unload()

    def call_in_loop(self, t, seed, prompt, latents, config, time_steps):
        """mflux calls it in each step, before doing the work: until it is evaluated, the step is only a plan."""
        import mlx.core as mx
        mx.eval(latents)
        try:
            self.step(t + 1, config.num_inference_steps)
        except Cancelled:
            raise KeyboardInterrupt    # what mflux understands as stopping between two steps

    def call_after_loop(self, seed, prompt, latents, config):
        self.leaves("transformer")

    def unload(self):
        if self.model is not None:
            import mlx.core as mx
            self.model = None
            gc.collect()
            mx.clear_cache()

    def size(self):
        if "mlx.core" not in sys.modules:
            return 0
        import mlx.core as mx
        if self.model is None:
            # When it is stopped half way, what it was painting is only let go of once the exception has gone.
            gc.collect()
            mx.clear_cache()
            left = mx.get_active_memory()
            return left if left > 1_000_000 else 0      # MLX always keeps a few bytes, and that is not being loaded
        return mx.get_active_memory() + mx.get_cache_memory()


class Pretended:
    """To try the rest without a model: a flat color that depends on what is asked."""

    def __init__(self, seconds=0.05):
        self.loaded, self.seconds = False, seconds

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


class PretendedHub:
    """To try the downloads without the internet: some 40 MB of nothing that take a while."""
    def __init__(self, seconds=0.2):
        self.seconds = seconds
        index = json.dumps(dict(weight_map=dict(all="0.safetensors"))).encode()
        self.contents = {f"{part}/{file}": data for part in PARTS for file, data in (("0.safetensors", bytes(13_000_000)), ("model.safetensors.index.json", index))}

    def files(self, name):
        return [(path, len(data), hashlib.sha256(data).hexdigest()) for path, data in self.contents.items()]

    def read(self, name, path, start):
        answer, read = io.BytesIO(self.contents[path][start:]), io.BytesIO.read
        answer.status = 206
        answer.read = lambda most: (time.sleep(self.seconds), read(answer, most))[1]
        return answer


class Studio:
    """One thing at a time, in the thread that calls `work`."""

    def __init__(self, engine, weights, idle=IDLE_SECONDS):
        self.engine, self.weights, self.idle = engine, weights, idle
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
        if order["kind"] == "delete":
            try:
                return self.weights.forget(order["job"])
            except OSError as error:
                return news.put(dict(error=str(error)))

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


def like(width, height, side=1024):
    """A size it can paint, with about the same proportions and as many pixels as a square of that side."""
    scale = (side * side / (width * height)) ** 0.5
    return tuple(max(256, min(1536, round(side * scale / 16) * 16)) for side in (width, height))


def smaller(image, most):
    """The picture to change, already turned if it is a photo, and never bigger than the result: FLUX 3 would look at up
    to 4 megapixels of it, which takes several times longer and more memory."""
    from PIL import Image, ImageOps
    picture = ImageOps.exif_transpose(Image.open(io.BytesIO(image))).convert("RGB")
    scale = (most / (picture.width * picture.height)) ** 0.5
    if scale < 1:
        picture = picture.resize([max(16, round(side * scale)) for side in picture.size], Image.LANCZOS)
    return picture


def check(body, models):
    """What is asked for, or ValueError with what is wrong."""
    prompt = body.get("prompt")
    if not isinstance(prompt, str) or not prompt.strip():
        raise ValueError("'prompt' is missing")
    if not models:
        raise Refused(503, "no_model", "There is no model installed")
    model = body.get("model") or models[-1]
    if model not in models:
        raise ValueError(f"'model' has to be one of {', '.join(models)}")
    job, steps = dict(prompt=prompt.strip()[:4000], model=model), MODELS[model]["steps"]
    images = body.get("images") or []
    side = body.get("side") or 1024
    usual = None if images and not body.get("width") and not body.get("height") else side
    for name, usual, least, most in (("side", 1024, 256, 1536), ("width", usual, 256, 1536), ("height", usual, 256, 1536), ("steps", steps, 1, 50)):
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


THERE_IS = "there is only /status, /machine, /models, /paint, /unload, /download, /cancel and /delete"


def handler(studio, port):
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
            if self.path == "/models":
                return self.answer(200, studio.weights.about())
            if self.path != "/status":
                return self.answer(404, dict(error=THERE_IS))
            models = studio.weights.installed()
            self.answer(200, dict(ready=bool(models), models=models, loaded=studio.size > 0, size=studio.size, busy=studio.busy))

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
            if self.path not in ("/paint", "/download", "/cancel", "/delete"):
                return self.answer(404, dict(error=THERE_IS))
            try:
                body = json.loads(raw)
                body = body if isinstance(body, dict) else {}
                if self.path != "/paint":
                    return self.manage(self.path, body)
                job = check(body, studio.weights.installed())
            except Refused as error:
                return self.answer(error.status, dict(error=str(error), code=error.code))
            except ValueError as error:
                return self.answer(400, dict(error=str(error)))
            self.paint(job)

        def manage(self, path, body):
            name, weights = body.get("model"), studio.weights
            if not isinstance(name, str) or name not in weights.folders:
                raise ValueError(f"'model' has to be one of {', '.join(weights.folders)}")
            if path == "/download":
                weights.fetch(name, body.get("accept"))
            elif path == "/cancel":
                weights.cancel(name)
            else:
                weights.cancel(name)
                problem = studio.ask("delete", name)["news"].get()      # in its turn: nobody can be painting with it
                if problem:
                    raise Refused(500, "not_deleted", problem["error"])
            self.answer(200, weights.about())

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


def serve(engine, weights, port, idle=IDLE_SECONDS):
    """Listens in other threads. The caller has to call `work`, because MLX does not like changing threads."""
    studio = Studio(engine, weights, idle)
    server = ThreadingHTTPServer(("127.0.0.1", port), handler(studio, port))
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return studio, server


def home_of(model):
    """Where it is kept. The folder had a Spanish name until December 2026, and whoever has the model there keeps it."""
    before = f"~/modelos/{model}"
    return before if os.path.exists(os.path.expanduser(before)) else f"~/models/{model}"


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="Paints for Astral")
    p.add_argument("--flux2", "--model", default=home_of("flux2-klein"), help="the folder of FLUX.2 klein: %(default)s")
    p.add_argument("--flux3", default=home_of("flux3-klein"), help="the folder of FLUX 3 Image Klein: %(default)s")
    p.add_argument("--port", type=int, default=8790)
    p.add_argument("--pretend", action="store_true", help="without models or the internet, to try the rest")
    o = p.parse_args()
    if o.pretend:
        nowhere = tempfile.TemporaryDirectory()
        weights = Weights({name: os.path.join(nowhere.name, name) for name in MODELS}, PretendedHub())
        engine = Pretended(1)
    elif importlib.util.find_spec("mflux") is None:
        sys.exit("mflux is not there")
    else:
        weights = Weights(dict(flux2=o.flux2, flux3=o.flux3))
        engine = Flux(weights.folders)
    studio, server = serve(engine, weights, o.port)
    print(f"listening on 127.0.0.1:{server.server_port}", flush=True)
    try:
        studio.work()
    except KeyboardInterrupt:
        pass
