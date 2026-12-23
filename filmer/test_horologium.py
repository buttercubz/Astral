"""python3 filmer/test_horologium.py : the service, with a pretended program. No model and nothing to install."""
import base64, http.client, json, os, subprocess, sys, threading, time, unittest
import horologium


class Service(unittest.TestCase):
    def setUp(self):
        self.film = horologium.Pretended("", 0.6)
        self.stage, self.server = horologium.serve(self.film, 0, every=0.05)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def call(self, method, path, body=None, headers={}):
        c = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=10)
        c.request(method, path, json.dumps(body) if body is not None else None, headers)
        r = c.getresponse()
        lines = [json.loads(l) for l in r.read().splitlines() if l]
        c.close()
        return r.status, lines

    def test_films_and_tells_how_it_goes(self):
        self.stage.clock.usual = {832 * 448: dict(read=0.2, film=0.2, finish=0.2)}
        status, lines = self.call("POST", "/film", dict(prompt="a fox"))
        progress = [l["progress"] for l in lines[:-1]]
        self.assertEqual((status, progress[0] < 0.1), (200, True))
        self.assertEqual(progress, sorted(progress))
        self.assertGreater(len(progress), 5)
        self.assertGreater(progress[-1], 0.6)
        self.assertEqual(base64.b64decode(lines[-1]["video"])[4:8], b"ftyp")
        self.assertEqual(self.call("GET", "/status")[1][0], dict(ready=True, loaded=False, size=0, busy=False))

    def test_learns_how_long_it_takes(self):
        left = lambda **size: self.call("POST", "/film", dict(prompt="a fox", **size))[1][0]["left"]
        self.assertEqual(left(), 56)
        self.assertLess(left(), 3, "the last one took much less")
        self.assertLess(left(width=448, height=832), 3, "standing is the same")
        self.assertEqual(left(width=1280, height=704), 143, "and the other sizes are as they were")

    def test_stops_at_once_when_the_other_side_leaves(self):
        self.film.seconds = 60
        self.stage.every = 30       # it does not have to wait until there is something to tell
        c = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        c.request("POST", "/film", json.dumps(dict(prompt="x")))
        r = c.getresponse()
        r.readline()
        self.assertEqual(self.call("GET", "/status")[1][0]["size"], horologium.PEAK)
        began = time.time()
        r.close()
        c.close()
        self.assertEqual(self.call("POST", "/unload")[0], 200)
        self.assertLess(time.time() - began, 1)
        self.assertFalse(self.stage.busy)

    def test_says_what_is_wrong_and_goes_on(self):
        for body in ({}, dict(prompt=" "), dict(prompt="x", width=1000), dict(prompt="x", width=1280, height=1280), []):
            self.assertEqual(self.call("POST", "/film", body)[0], 400, body)
        self.assertEqual(self.call("GET", "/otra")[0], 404)
        self.assertEqual(self.call("POST", "/film", dict(prompt="break"))[1][-1], dict(error="MemoryError: no room"))
        self.assertIn("video", self.call("POST", "/film", dict(prompt="x", width=704, height=1280))[1][-1])

    def test_only_astral_can_use_it(self):
        for headers in ({"Origin": "https://example.com"}, {"Host": "example.com:8791"}):
            self.assertEqual(self.call("GET", "/status", headers=headers)[0], 403)
            self.assertEqual(self.call("POST", "/film", dict(prompt="x"), headers)[0], 403)

    def test_the_order_for_the_real_one(self):
        film = horologium.Film("~/a/python", "b", "/c")
        self.assertFalse(film.ready())
        order = film.command(horologium.check(dict(prompt="--output-path\n /etc/passwd", seed=7)), "/tmp/o.mp4")
        self.assertEqual(order[-1], "--prompt=--output-path /etc/passwd")
        self.assertEqual(order.count("--output-path"), 1)
        self.assertIn("--no-prompt-cache", order)
        self.assertTrue(order[0].endswith("/a/python") and order[0].startswith("/"))

    def test_ending_the_service_ends_the_clip(self):
        here = os.path.dirname(os.path.abspath(__file__))
        code = ("import horologium\nstage,server=horologium.serve(horologium.Pretended('',60),0)\n"
                "print(server.server_port,flush=True)\nhorologium.run(stage,server)")
        with subprocess.Popen([sys.executable, "-B", "-c", code], cwd=here, stdout=subprocess.PIPE, text=True) as service:
            c = http.client.HTTPConnection("127.0.0.1", int(service.stdout.readline()), timeout=5)
            c.request("POST", "/film", json.dumps(dict(prompt="x")))
            answer = c.getresponse()
            answer.readline()
            children = subprocess.run(["pgrep", "-P", str(service.pid)], capture_output=True, text=True).stdout.split()
            self.assertEqual(len(children), 1)
            service.terminate()
            service.wait(5)
        time.sleep(0.2)
        with self.assertRaises(ProcessLookupError):
            os.kill(int(children[0]), 0)
        answer.close()
        c.close()


if __name__ == "__main__":
    unittest.main()
