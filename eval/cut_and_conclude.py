#!/usr/bin/env python3
"""Phase 0, first question: if thinking is cut short and the model is asked to conclude, is the answer still good?

    python3 eval/cut_and_conclude.py MODEL [--bench ~/model-bench] [--cuts 2000,4000] [--n 40]

It needs a battery of questions with their answers, which is not in this repository: `tasks_text.py`, `tasks_code.py` and
`results/` in the folder of --bench. Run it on the machine with Ollama, once the battery is over. It takes the questions the model thought longest about in the
battery, which also has the score without a cut, and only reads from it. One line per question goes to eval/results/;
running it again continues where it was.
"""
import argparse, http.client, json, os, sys, time

CONCLUDE = ("The time to think is over. With what you already have, give the final answer to the first question, "
            "in exactly the format it asked for. Do not go on analyzing.")

p = argparse.ArgumentParser()
p.add_argument("model")
p.add_argument("--bench", default="~/model-bench")
p.add_argument("--cuts", default="2000,4000")
p.add_argument("--n", type=int, default=40)
p.add_argument("--port", type=int, default=11434)
o = p.parse_args()
cuts = sorted(int(c) for c in o.cuts.split(","))
bench = os.path.expanduser(o.bench)
file = o.model.replace(":", "_")

sys.dont_write_bytecode = True
os.environ["BENCH_LOCAL"] = "1"
sys.path.insert(0, bench)
import tasks_code, tasks_text  # noqa: E402

tasks = {t["id"]: t for t in tasks_text.T + tasks_code.T if t["check"]}


def results(level):
    path = f"{bench}/results/{file}@{level}.jsonl"
    return {r["id"]: r for r in map(json.loads, open(path))} if os.path.exists(path) else {}


def stream(messages, think, stop_at=None, limit=26000):
    """Yields (thinking, answer, pieces of thinking). Leaving the loop closes the connection, and that stops the model."""
    body = {"model": o.model, "messages": messages, "think": think, "stream": True, "keep_alive": "15m",
            "options": {"num_ctx": 32768, "num_predict": limit, "seed": 7}}
    c = http.client.HTTPConnection("127.0.0.1", o.port, timeout=300)
    thinking = answer = ""
    n = 0
    try:
        c.request("POST", "/api/chat", json.dumps(body).encode(), {"Content-Type": "application/json"})
        r = c.getresponse()
        if r.status != 200:
            sys.exit(f"HTTP {r.status}: {r.read()[:300].decode(errors='replace')}")
        for line in r:
            d = json.loads(line)
            if "error" in d:
                raise RuntimeError(d["error"])
            m = d.get("message", {})
            if m.get("thinking"):
                thinking += m["thinking"]
                n += 1      # Ollama sends about one token per piece
            answer += m.get("content") or ""
            yield thinking, answer, n
    finally:
        c.close()


def score(task, answer):
    s = task["check"](answer)
    return float(s[0] if isinstance(s, tuple) else s)


def one(task):
    ask = [{"role": "user", "content": task["prompt"]}]
    at, t0, answer = {}, time.time(), ""
    for thinking, answer, n in stream(ask, True):
        for cut in cuts:
            if n >= cut and cut not in at:
                at[cut] = (thinking, time.time() - t0)
        if cuts[-1] in at:
            break
    row = {}
    for cut in cuts:
        if cut not in at:      # it finished by itself before the cut
            row[cut] = {"cut": False, "score": score(task, answer), "secs": round(time.time() - t0, 1)}
            continue
        thinking, spent = at[cut]
        t1, final = time.time(), ""
        for _, final, _ in stream(ask + [{"role": "assistant", "content": thinking}, {"role": "user", "content": CONCLUDE}],
                                  False, limit=4000):
            pass
        row[cut] = {"cut": True, "score": score(task, final), "secs": round(spent + time.time() - t1, 1), "text": final[:2000]}
    return row


full, off = results("on"), results("off")
chosen = [r for r in full.values() if r["id"] in tasks and (r.get("tokens_out", 0) > cuts[0] or r.get("note") == "tiempo")]
chosen = sorted(chosen, key=lambda r: -r.get("tokens_out", 0))[:o.n]
if not chosen:
    sys.exit(f"No results of {o.model} with long thinking in {bench}/results: the battery has to finish it first.")

here = os.path.dirname(os.path.abspath(__file__)) + "/results"
os.makedirs(here, exist_ok=True)
path = f"{here}/cut_{file}.jsonl"
done = {r["id"]: r for r in map(json.loads, open(path))} if os.path.exists(path) else {}
for i, r in enumerate(chosen, 1):
    if r["id"] in done:
        continue
    row = {"id": r["id"], "cat": r["cat"], "full": r["score"], "full_secs": r["secs"], "off": off.get(r["id"], {}).get("score"),
           "cuts": {str(k): v for k, v in one(tasks[r["id"]]).items()}}
    done[r["id"]] = row
    with open(path, "a") as f:
        f.write(json.dumps(row, ensure_ascii=False) + "\n")
    print(f"{i:3}/{len(chosen)} {r['id']:4} {r['cat']:9} full {r['score']:.0f}  " +
          "  ".join(f"{k}: {v['score']:.0f} ({v['secs']} s)" for k, v in row["cuts"].items()), flush=True)

rows = [done[r["id"]] for r in chosen]
print(f"\n{o.model}, the {len(rows)} questions it thought longest about\n")
print(f"{'':28}{'right':>7}{'median s':>10}")
line = lambda name, scores, secs: print(f"{name:28}{sum(scores):7.1f}{sorted(secs)[len(secs) // 2] if secs else '':>10}")
line("without a cut", [r["full"] for r in rows], [r["full_secs"] for r in rows])
if all(r["off"] is not None for r in rows):
    line("without thinking", [r["off"] for r in rows], [])
for k in map(str, cuts):
    v = [r["cuts"][k] for r in rows]
    line(f"{k}, what is cut is lost", [0 if x["cut"] else x["score"] for x in v], [x["secs"] for x in v])
    line(f"{k}, cut and conclude", [x["score"] for x in v], [x["secs"] for x in v])
