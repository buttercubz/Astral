"""python3 painter/test_pictor.py : the service, with a pretended engine. No model and nothing to install."""
import base64, collections, http.client, json, os, struct, sys, tempfile, threading, time, unittest
from unittest import mock
import pictor


class Hub(pictor.PretendedHub):
    """Small files, and it can go wrong on purpose."""
    def __init__(self):
        super().__init__(0)
        self.contents = {path: data[:3_000_000] for path, data in self.contents.items()}
        self.asked, self.cuts, self.gate = [], 0, None

    def read(self, name, path, start):
        self.asked.append((path, start))
        answer = super().read(name, path, start)
        inside, sent = answer.read, []

        def read(most):
            if sent and self.cuts:
                self.cuts -= 1
                raise ConnectionResetError("cut")
            if sent and self.gate:
                self.gate.wait(5)
            sent.append(1)
            return inside(most)
        answer.read = read
        return answer


def room(free):
    """A disk with this much free. The one of the machine that runs the tests may be too full to bring a model."""
    return mock.patch("shutil.disk_usage", return_value=collections.namedtuple("Usage", "free")(free))


class Service(unittest.TestCase):
    def setUp(self):
        disk = room(1_000_000_000_000)
        disk.start()
        self.addCleanup(disk.stop)
        self.engine = pictor.Pretended(0.03)
        self.place = tempfile.TemporaryDirectory()
        self.hub = Hub()
        self.weights = pictor.Weights({name: os.path.join(self.place.name, name) for name in pictor.MODELS}, self.hub)
        self.weights.patience = 0.01
        for name in pictor.MODELS:
            self.put(name)
        self.studio, self.server = pictor.serve(self.engine, self.weights, 0, idle=0.5)
        self.worker = threading.Thread(target=self.studio.work, daemon=True)
        self.worker.start()

    def tearDown(self):
        self.studio.orders.put(None)
        self.server.shutdown()
        self.server.server_close()
        self.weights.stop.set()
        self.place.cleanup()

    def put(self, name):
        for path, data in self.hub.contents.items():
            path = os.path.join(self.weights.folders[name], path)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "wb") as f:
                f.write(data[:100])

    def models(self):
        return self.call("GET", "/models")[1][0]

    def until(self, true):
        end = time.time() + 5
        while not true():
            self.assertLess(time.time(), end, "it takes too long")
            time.sleep(0.01)

    def call(self, method, path, body=None, headers={}):
        c = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        c.request(method, path, json.dumps(body) if body is not None else None, headers)
        r = c.getresponse()
        lines = [json.loads(l) for l in r.read().splitlines() if l]
        c.close()
        return r.status, lines

    def test_paints_and_tells_each_step(self):
        status, lines = self.call("POST", "/paint", dict(prompt="a fox", width=320, height=256, steps=3))
        self.assertEqual([200, [(l["step"], l["total"]) for l in lines[:-1]]], [status, [(0, 3), (1, 3), (2, 3), (3, 3)]])
        png = base64.b64decode(lines[-1]["image"])
        self.assertEqual(struct.unpack(">II", png[16:24]), (320, 256))

    def test_says_what_is_wrong(self):
        for body in ({}, dict(prompt=" "), dict(prompt="x", width=100), dict(prompt="x", width=1000), dict(prompt="x", steps=99), dict(prompt="x", side="big"), dict(prompt="x", side=100), dict(prompt="x", model="flux1"), dict(prompt="x", images=["ñ"]), dict(prompt="x", images=[""] * 5), []):
            self.assertEqual(self.call("POST", "/paint", body)[0], 400, body)
        self.assertEqual(self.call("GET", "/otra")[0], 404)

    def test_says_what_the_machine_is_and_not_whose(self):
        status, [machine] = self.call("GET", "/machine")
        self.assertEqual(status, 200)
        self.assertLessEqual(set(machine), {"model", "chip", "system", "memory", "available", "disk", "battery", "plugged"})
        self.assertGreater(machine["disk"], 0)
        if sys.platform == "darwin":
            self.assertRegex(machine["model"] + machine["chip"] + machine["system"], r"^[\w .,()-]+$")
            self.assertTrue(0 < machine["available"] < machine["memory"])
            self.assertIn(machine["plugged"], (True, False))
        self.assertEqual(self.call("GET", "/machine", headers={"Origin": "https://example.com"})[0], 403)

    def test_a_change_is_the_size_of_the_original(self):
        self.assertEqual([pictor.like(*s) for s in ((1024, 1024), (4032, 3024), (3024, 4032), (100, 3000))],
                         [(1024, 1024), (1184, 880), (880, 1184), (256, 1536)])
        image = base64.b64encode(b"x").decode()
        self.assertIsNone(pictor.check(dict(prompt="x", images=[image]), ["flux2"])["width"])
        self.assertEqual(pictor.check(dict(prompt="x", images=[image], width=512), ["flux2"])["height"], 1024)
        self.assertEqual(pictor.check(dict(prompt="x"), ["flux2"])["width"], 1024)
        self.assertEqual(pictor.like(4032, 3024, 768), (880, 672))
        self.assertEqual([pictor.check(dict(prompt="x", side=768), ["flux2"])[k] for k in ("width", "height")], [768, 768])
        self.assertIsNone(pictor.check(dict(prompt="x", side=768, images=[image]), ["flux2"])["width"])

    def test_paints_with_the_one_that_is_asked(self):
        self.assertEqual(self.call("GET", "/status")[1][0]["models"], ["flux2", "flux3"])
        for body, steps in ((dict(model="flux2"), 4), (dict(model="flux3"), 8), ({}, 8), (dict(model="flux3", steps=16), 16)):
            lines = self.call("POST", "/paint", dict(prompt="x", width=256, height=256, **body))[1]
            self.assertEqual(lines[0]["total"], steps, body)
        self.assertEqual(pictor.check(dict(prompt="x"), ["flux2"])["model"], "flux2")

    def test_downloads_and_deletes(self):
        self.assertEqual(self.call("POST", "/delete", dict(model="flux3"))[0], 200)
        self.assertEqual(self.call("GET", "/status")[1][0]["models"], ["flux2"])
        self.assertFalse(os.path.exists(self.weights.folders["flux3"]))
        status, [refused] = self.call("POST", "/download", dict(model="flux3"))
        self.assertEqual([400, "license"], [status, refused["code"]])
        self.hub.gate = threading.Event()
        status, [about] = self.call("POST", "/download", dict(model="flux3", accept=True))
        self.assertEqual([200, True, False], [status, about["flux3"]["downloading"], about["flux3"]["installed"]])
        self.until(lambda: self.models()["flux3"]["got"] > 0)
        self.assertEqual(self.call("GET", "/status")[1][0]["models"], ["flux2"], "half way it is not there yet")
        self.assertIn("image", self.call("POST", "/paint", dict(prompt="x", width=256, height=256))[1][-1], "it paints meanwhile")
        self.hub.gate.set()
        self.until(lambda: self.models()["flux3"]["installed"])
        self.assertEqual(self.call("GET", "/status")[1][0]["models"], ["flux2", "flux3"])
        self.assertFalse(os.path.exists(self.weights.folders["flux3"] + ".part"))

    def test_goes_on_where_it_was(self):
        self.call("POST", "/delete", dict(model="flux2"))
        self.hub.gate = threading.Event()
        self.call("POST", "/download", dict(model="flux2"))
        self.until(lambda: self.models()["flux2"]["got"] > 0)
        threading.Timer(0.1, self.hub.gate.set).start()
        [about] = self.call("POST", "/cancel", dict(model="flux2"))[1]
        got = about["flux2"]["got"]
        self.assertGreater(got, 0)
        self.assertFalse(about["flux2"]["downloading"] or about["flux2"]["installed"])
        self.hub.asked.clear()
        self.call("POST", "/download", dict(model="flux2"))
        self.until(lambda: self.models()["flux2"]["installed"])
        self.assertEqual(self.hub.asked[0][1], got)
        with open(os.path.join(self.weights.folders["flux2"], "transformer", "0.safetensors"), "rb") as f:
            self.assertEqual(f.read(), self.hub.contents["transformer/0.safetensors"])

    def test_a_download_that_goes_wrong(self):
        self.call("POST", "/delete", dict(model="flux2"))
        self.hub.cuts = 3
        self.call("POST", "/download", dict(model="flux2"))
        self.until(lambda: self.models()["flux2"]["installed"])
        self.assertEqual(self.hub.cuts, 0, "it has insisted")
        files = self.hub.files
        for problem, broken in (("damaged", lambda name: [(p, s, "0" * 64) for p, s, _ in files(name)]),
                                ("damaged", lambda name: [("../../outside", 3, None)]),
                                ("no_internet", mock.Mock(side_effect=ConnectionError("no")))):
            self.call("POST", "/delete", dict(model="flux2"))
            self.hub.files = broken
            self.call("POST", "/download", dict(model="flux2"))
            self.until(lambda: self.models()["flux2"]["problem"])
            about = self.models()["flux2"]
            self.assertEqual([problem, False, False], [about["problem"], about["installed"], about["downloading"]])
        self.hub.files = files
        self.call("POST", "/download", dict(model="flux2"))
        self.until(lambda: self.models()["flux2"]["installed"])
        self.assertIsNone(self.models()["flux2"]["problem"])

    def test_does_not_fill_the_disk(self):
        self.call("POST", "/delete", dict(model="flux2"))
        with room(9_000_000_000):
            status, [refused] = self.call("POST", "/download", dict(model="flux2"))
        self.assertEqual([507, "no_space"], [status, refused["code"]])
        self.assertEqual(os.listdir(self.place.name), ["flux3"])

    def test_without_any_model(self):
        for name in pictor.MODELS:
            self.call("POST", "/delete", dict(model=name))
        self.assertEqual([[], False], [self.call("GET", "/status")[1][0][k] for k in ("models", "ready")])
        status, [refused] = self.call("POST", "/paint", dict(prompt="x"))
        self.assertEqual([503, "no_model"], [status, refused["code"]])

    def test_only_deletes_what_is_of_the_model(self):
        folder = self.weights.folders["flux2"]
        for path in ("mine.txt", ".cache"):
            with open(os.path.join(folder, path), "w") as f:
                f.write("x")
        self.call("POST", "/delete", dict(model="flux2"))
        self.assertEqual(os.listdir(folder), ["mine.txt"])
        os.makedirs(os.path.join(folder, ".cache"))
        self.call("POST", "/delete", dict(model="flux2"))
        self.assertEqual(sorted(os.listdir(folder)), [".cache", "mine.txt"], "there is no model here, so it is not ours")
        self.assertEqual(self.call("POST", "/delete", dict(model="../flux3"))[0], 400)
        self.assertEqual(self.call("GET", "/status")[1][0]["models"], ["flux3"])

    def test_frees_the_space_also_in_the_cache_of_hugging_face(self):
        repo = os.path.join(self.place.name, "models--someone--flux2")
        folder, blobs = os.path.join(repo, "snapshots", "755dc"), os.path.join(repo, "blobs")
        os.makedirs(blobs)
        outside = os.path.join(self.place.name, "outside")
        for path in (outside, os.path.join(blobs, "another")):
            with open(path, "w") as f:
                f.write("x")
        for i, (path, data) in enumerate(self.hub.contents.items()):
            path = os.path.join(folder, path)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(os.path.join(blobs, str(i)), "wb") as f:
                f.write(data[:100])
            os.symlink(os.path.relpath(os.path.join(blobs, str(i)), os.path.dirname(path)), path)
        os.symlink(outside, os.path.join(folder, "vae", "link"))
        self.weights.folders["flux2"] = os.path.realpath(folder)
        self.assertIn("flux2", self.weights.installed())
        self.assertEqual(self.call("POST", "/delete", dict(model="flux2"))[0], 200)
        self.assertEqual([["another"], True, ["flux3"]], [os.listdir(blobs), os.path.exists(outside), self.weights.installed()])

    def test_does_not_delete_what_is_painting(self):
        order = self.studio.ask("paint", dict(prompt="x", model="flux2", steps=10, width=256, height=256))
        while not order["news"].get().get("step"):
            pass
        seen = []
        asks = threading.Thread(target=lambda: seen.append(self.call("POST", "/delete", dict(model="flux2"))[0]))
        asks.start()
        time.sleep(0.1)
        self.assertEqual([[], ["flux2", "flux3"]], [seen, self.weights.installed()])
        asks.join()
        self.assertEqual([[200], ["flux3"]], [seen, self.weights.installed()])

    def test_only_astral_can_use_it(self):
        for headers in ({"Origin": "https://example.com"}, {"Host": "example.com:8790"}):
            self.assertEqual(self.call("GET", "/status", headers=headers)[0], 403)
            self.assertEqual(self.call("POST", "/paint", dict(prompt="x"), headers)[0], 403)
            self.assertEqual(self.call("GET", "/models", headers=headers)[0], 403)
            for path in ("/download", "/cancel", "/delete"):
                self.assertEqual(self.call("POST", path, dict(model="flux2"), headers)[0], 403)

    def test_lets_go_of_the_memory(self):
        size = lambda: self.call("GET", "/status")[1][0]["size"]
        self.assertEqual(size(), 0)
        self.call("POST", "/paint", dict(prompt="x", width=256, height=256, steps=1))
        self.assertGreater(size(), 0)
        self.call("POST", "/unload")
        self.assertEqual(size(), 0)
        self.call("POST", "/paint", dict(prompt="x", width=256, height=256, steps=1))
        time.sleep(0.8)
        self.assertEqual(size(), 0, "after a while without work it leaves by itself")

    def test_stops_when_the_other_side_leaves(self):
        c = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        c.request("POST", "/paint", json.dumps(dict(prompt="x", steps=50)))
        c.getresponse().readline()
        c.sock.shutdown(2) if c.sock else None
        c.close()
        started = time.time()
        self.assertEqual(self.call("POST", "/paint", dict(prompt="y", width=256, height=256, steps=1))[0], 200)
        self.assertLess(time.time() - started, 1, "50 steps would take 1.5 seconds")

    def test_an_error_does_not_close_the_door(self):
        def broken(job, step):
            raise RuntimeError("out of memory")
        good, self.engine.paint = self.engine.paint, broken
        self.assertEqual(self.call("POST", "/paint", dict(prompt="x"))[1][-1], dict(error="RuntimeError: out of memory"))
        self.engine.paint = good
        self.assertIn("image", self.call("POST", "/paint", dict(prompt="x", width=256, height=256, steps=1))[1][-1])


if __name__ == "__main__":
    unittest.main()
