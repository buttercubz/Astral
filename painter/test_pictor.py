"""python3 painter/test_pictor.py : the service, with a pretended engine. No model and nothing to install."""
import base64, http.client, json, struct, sys, threading, time, unittest
import pictor


class Service(unittest.TestCase):
    def setUp(self):
        self.engine = pictor.Pretended(0.03)
        self.studio, self.server = pictor.serve(self.engine, 0, idle=0.5)
        self.worker = threading.Thread(target=self.studio.work, daemon=True)
        self.worker.start()

    def tearDown(self):
        self.studio.orders.put(None)
        self.server.shutdown()
        self.server.server_close()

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
        for body in ({}, dict(prompt=" "), dict(prompt="x", width=100), dict(prompt="x", width=1000), dict(prompt="x", steps=99), dict(prompt="x", images=["ñ"]), dict(prompt="x", images=[""] * 5), []):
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
        self.assertIsNone(pictor.check(dict(prompt="x", images=[image]), 4)["width"])
        self.assertEqual(pictor.check(dict(prompt="x", images=[image], width=512), 4)["height"], 1024)
        self.assertEqual(pictor.check(dict(prompt="x"), 4)["width"], 1024)

    def test_only_astral_can_use_it(self):
        for headers in ({"Origin": "https://example.com"}, {"Host": "example.com:8790"}):
            self.assertEqual(self.call("GET", "/status", headers=headers)[0], 403)
            self.assertEqual(self.call("POST", "/paint", dict(prompt="x"), headers)[0], 403)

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
