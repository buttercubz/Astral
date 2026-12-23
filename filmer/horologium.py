#!/usr/bin/env python3
"""Films for Astral, next to Ollama: clips of five seconds with FastMetal-5B-QAD, which Ollama does not run.

    python3 horologium.py --python ENV/bin/python --program FASTVIDEO --model WEIGHTS [--port 8791]

Each clip is another program that begins and ends: FastVideo's own example. That is what makes it easy to stop it at any
moment, and nothing stays in memory. It only listens in this machine, and what is asked for is not written anywhere.

    GET  /status    {"ready", "loaded", "size", "busy"}
    POST /film      {"prompt", "width"?, "height"?, "seed"?}, answered line by line:
                    {"progress": 0.31, "left": 92} ... {"video": base64 of an MP4, "seconds": 132.1} or {"error": "..."}
                    Closing the connection stops it at once.
    POST /unload    when nothing of it is left in memory
"""
import argparse, base64, json, os, queue, random, select, signal, socket, subprocess, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MOST_BODY = 64 * 1024
PEAK = 10_200_000_000
EXAMPLE = "examples/inference/basic/mlx_wan22_generate.py"
FRAMES = 121    # five seconds
# Seconds of each part by size, measured in an M1 Max: reading the prompt, the three steps, and turning it into frames.
USUAL = {(832, 448): dict(read=22, film=28, finish=6), (1280, 704): dict(read=22, film=95, finish=26)}
# What the program writes when each part ends.
ENDS = (("read", "[5B] DiT loaded"), ("film", "[5B] denoise"), ("finish", "[5B] wrote metrics"))


class Clock:
    """The three steps are so long that telling them says little. How long each part takes hardly changes, so time is a
    better guide, corrected with the last clip."""

    def __init__(self):
        self.usual = {w * h: dict(parts) for (w, h), parts in USUAL.items()}

    def start(self, width, height):
        self.size = width * height
        if self.size not in self.usual:
            near = min(self.usual, key=lambda size: abs(size - self.size))
            self.usual[self.size] = {n: t * (1 if n == "read" else self.size / near) for n, t in self.usual[near].items()}
        self.parts = [name for name, _ in ENDS]
        self.taken, self.began = {}, time.time()

    def expected(self, name):
        return self.usual[self.size][name]

    def heard(self, line):
        """Something the program has written."""
        for name, mark in ENDS:
            if line.startswith(mark) and name not in self.taken:
                self.taken[name] = time.time() - self.began
                self.began = time.time()

    def finished(self):
        for name, seconds in self.taken.items():
            self.usual[self.size][name] = max(0.1, seconds)

    def now(self):
        done, left = 0.0, 0.0
        current = next((n for n in self.parts if n not in self.taken), None)
        for name in self.parts:
            expected = self.expected(name)
            if name in self.taken:
                done += expected
            elif name == current:
                passed = min(time.time() - self.began, expected * 0.97)     # it waits there if it takes longer
                done, left = done + passed, left + expected - passed
            else:
                left += expected
        return dict(progress=round(done / (done + left), 3), left=round(left))


class Film:
    """The real one."""

    def __init__(self, python, program, model):
        self.python, self.program, self.model = (os.path.abspath(os.path.expanduser(p)) for p in (python, program, model))

    def ready(self):
        return all(os.path.exists(p) for p in (self.python, os.path.join(self.program, EXAMPLE), os.path.join(self.model, "mlx_dit.safetensors")))

    def command(self, job, out):
        return [self.python, EXAMPLE, "--mlx-checkpoint", self.model, "--text-encoder-root", self.model,
                "--vae-root", os.path.join(self.model, "vae"), "--width", str(job["width"]), "--height", str(job["height"]),
                "--text-encoder-device", "mps", "--num-frames", str(FRAMES), "--seed", str(job["seed"]), "--output-path", out, "--metrics-json", out + ".json",
                "--fast", "--no-prompt-cache",          # it would keep every prompt in a hidden folder
                "--prompt=" + job["prompt"]]            # with "=" it is never taken for an option

    def run(self, job, out):
        env = dict(os.environ, PYTHONPATH=".", PYTHONUNBUFFERED="1", HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")
        return subprocess.Popen(self.command(job, out), cwd=self.program, env=env, stdin=subprocess.DEVNULL,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace",
                                start_new_session=True)     # to be able to end it with everything it starts


class Pretended(Film):
    """To try the rest without a model: it takes a few seconds and gives always the same clip."""

    def __init__(self, clip, seconds=6.0):
        self.clip, self.seconds = clip, seconds

    def ready(self):
        return True

    def command(self, job, out):
        acting = ("import shutil,sys,time\nclip,out,seconds,prompt=sys.argv[1:5]\n"
                  "if 'break' in prompt: print('Traceback',flush=True); sys.exit('MemoryError: no room')\n"
                  "for line in ('[5B] DiT loaded in 0.1s','[5B] denoise 3 steps in 1s','[5B] wrote metrics x'):\n"
                  "    time.sleep(float(seconds)/3)\n"
                  "    if 'metrics' in line: shutil.copy(clip,out) if clip else open(out,'wb').write(b'\\0\\0\\0\\x18ftypmp42')\n"
                  "    print(line,flush=True)\n")
        return [sys.executable, "-c", acting, self.clip or "", out, str(self.seconds), job["prompt"]]

    def run(self, job, out):
        return subprocess.Popen(self.command(job, out), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT, text=True, start_new_session=True)


class Set:
    """Where it is filmed. One at a time."""

    def __init__(self, film, every=2.0):
        self.film, self.every, self.clock = film, every, Clock()
        self.lock, self.busy, self.program = threading.Lock(), False, None

    def shoot(self, job, gone=lambda: False):
        """Gives how it goes every couple of seconds, and then the video. It ends as soon as whoever asked is gone."""
        with self.lock, tempfile.TemporaryDirectory() as folder:
            self.busy = True
            out, began = os.path.join(folder, "clip.mp4"), time.time()
            self.clock.start(job["width"], job["height"])
            program = self.program = self.film.run(job, out)
            lines, last = queue.Queue(), ""

            def listen():
                for line in program.stdout:
                    lines.put(line)
                lines.put(None)
            threading.Thread(target=listen, daemon=True).start()
            try:
                yield self.clock.now()
                told = time.time()
                while True:
                    try:
                        line = lines.get(timeout=min(0.2, self.every))
                    except queue.Empty:
                        if gone():
                            return
                        if time.time() - told >= self.every:
                            yield self.clock.now()
                            told = time.time()
                        continue
                    if line is None:
                        break
                    self.clock.heard(line)
                    last = line.strip() or last
                if program.wait() or not os.path.exists(out):
                    why = last[:300] if ":" in last else f"it ended with {program.returncode}"
                    print(why, file=sys.stderr, flush=True)
                    yield dict(error=why)
                    return
                self.clock.finished()
                with open(out, "rb") as f:
                    yield dict(video=base64.b64encode(f.read()).decode(), seconds=round(time.time() - began, 1))
            finally:
                self.stop()
                self.busy = False

    def stop(self):
        """Ends the clip and everything it has started."""
        if self.program and self.program.poll() is None:
            os.killpg(self.program.pid, signal.SIGKILL)
            self.program.wait()


def check(body):
    """What is asked for, or ValueError with what is wrong."""
    prompt = body.get("prompt")
    if not isinstance(prompt, str) or not prompt.strip():
        raise ValueError("'prompt' is missing")
    job = dict(prompt=" ".join(prompt.split())[:3000])
    for name, usual in (("width", 832), ("height", 448)):
        value = job[name] = body.get(name) or usual
        if not isinstance(value, int) or not 256 <= value <= 1280 or value % 32:
            raise ValueError(f"'{name}' has to be a multiple of 32 between 256 and 1280")
    if job["width"] * job["height"] > 1280 * 704:
        raise ValueError("it can be as big as 1280x704, lying or standing")
    seed = body.get("seed")
    job["seed"] = seed if isinstance(seed, int) and 0 <= seed < 2**31 else random.randrange(2**31)
    return job


def handler(stage):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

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

        def gone(self):
            """Writing only fails the second or third time, and through a tunnel later. Reading knows it at once."""
            try:
                return bool(select.select([self.connection], [], [], 0)[0]) and not self.connection.recv(1, socket.MSG_PEEK)
            except OSError:
                return True

        def do_GET(self):
            if not self.allowed():
                return
            if self.path != "/status":
                return self.answer(404, dict(error="there is only /status, /film and /unload"))
            self.answer(200, dict(ready=stage.film.ready(), loaded=stage.busy, size=PEAK if stage.busy else 0, busy=stage.busy))

        def do_POST(self):
            if not self.allowed():
                return
            size = int(self.headers.get("Content-Length") or 0)
            if size > MOST_BODY:
                return self.answer(413, dict(error="too big"))
            raw = self.rfile.read(size)
            if self.path == "/unload":
                with stage.lock:
                    pass        # whoever was filming has finished, or has been stopped
                return self.answer(200, dict(loaded=False))
            if self.path != "/film":
                return self.answer(404, dict(error="there is only /status, /film and /unload"))
            try:
                body = json.loads(raw)
                job = check(body if isinstance(body, dict) else {})
            except ValueError as error:
                return self.answer(400, dict(error=str(error)))
            shooting = stage.shoot(job, self.gone)
            try:
                self.send_response(200)
                self.send_header("Content-Type", "application/x-ndjson")
                self.send_header("Connection", "close")
                self.end_headers()
                for news in shooting:
                    self.wfile.write(json.dumps(news).encode() + b"\n")
                    self.wfile.flush()
            except OSError:
                pass            # the other side has left
            finally:
                shooting.close()
    return Handler


def serve(film, port, every=2.0):
    stage = Set(film, every)
    server = ThreadingHTTPServer(("127.0.0.1", port), handler(stage))
    server.daemon_threads = True
    return stage, server


def run(stage, server):
    """Until it is told to end. The clip ends with it: it would go on by itself, and with all the memory."""
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        stage.stop()


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="Films for Astral")
    p.add_argument("--python", help="the one that has FastVideo installed")
    p.add_argument("--program", help="the folder of FastVideo")
    p.add_argument("--model", help="the folder with the weights")
    p.add_argument("--port", type=int, default=8791)
    p.add_argument("--pretend", nargs="?", const="", metavar="CLIP.mp4", help="without a model, to try the rest")
    o = p.parse_args()
    if o.pretend is None and not (o.python and o.program and o.model):
        p.error("--python, --program and --model are needed")
    film = Film(o.python, o.program, o.model) if o.pretend is None else Pretended(o.pretend)
    if not film.ready():
        sys.exit("Something is missing: the weights, FastVideo or its Python")
    stage, server = serve(film, o.port)
    print(f"listening on 127.0.0.1:{server.server_port}", flush=True)
    run(stage, server)
