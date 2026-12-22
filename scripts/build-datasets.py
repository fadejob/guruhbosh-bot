"""Build the compact data assets in src/data from two public Uzbek datasets.

  uznlp-uz/UzEDSA (CC-BY-4.0)                -> emotion.json (word weights)

Usage: python -I scripts/build-datasets.py <dir with uzedsa.tsv and oasst.parquet>   (needs pyarrow)
`fold` must stay identical to fold() in src/lib/uzbek.ts.
"""
import collections, csv, io, json, math, os, random, re, sys

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")
SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "data")
random.seed(7)

CYR = dict(zip("абвгдежзийклмнопрстуфхцчшщъыьэюяёўқғҳ",
               "a b v g d e j z i y k l m n o p r s t u f x s ch sh sh - i - e yu ya yo o q g x".split()))
CYR["ъ"] = CYR["ь"] = ""


def latin(s):
    return "".join(CYR.get(c, c) for c in s)


def fold(s):
    s = latin(s.lower())
    s = re.sub(r"[‘’ʻʼ`'´]", "", s)
    s = re.sub(r"(?<![cs])h", "x", s)
    return re.sub(r"(.)\1{2,}", r"\1", s)


def feats(s):
    f = fold(s)
    return {w[:6] for w in re.findall(r"[a-z]{2,}", f)} | set(re.findall(r"[\U0001F300-\U0001FAFF\u2764]", s))


# ---------- emotions ----------
CLASSES = ["JOY", "ANG", "SAD", "SUR", "FEA", "NEU"]
MERGE = {"DIS": "ANG"}
rows = []
with open(os.path.join(SRC, "uzedsa.tsv"), encoding="utf-8") as fh:
    for r in csv.DictReader(fh, delimiter="\t"):
        e = MERGE.get(r["Emotion_primary"], r["Emotion_primary"])
        if e in CLASSES:
            rows.append((r["Text_uz (izoh)"], e, r["Domain"]))
random.shuffle(rows)
cut = len(rows) * 9 // 10


def train(data):
    n, tot, df = {c: collections.Counter() for c in CLASSES}, collections.Counter(), collections.Counter()
    for t, e, _ in data:
        for w in feats(t):
            n[e][w] += 1
            df[w] += 1
        tot[e] += 1
    model = {}
    for w, c in df.items():
        if c < 25:
            continue
        p = [math.log((n[e][w] + 0.5) / (tot[e] + 1)) for e in CLASSES]
        m = sum(p) / len(p)
        v = [round((x - m) * 10) for x in p]
        if max(v) - min(v) >= 8:
            model[w] = (v, c * (max(v) - min(v)))
    keep = sorted(model, key=lambda w: -model[w][1])[:6000]
    return {w: model[w][0] for w in keep}


def predict(model, t):
    s = [0] * len(CLASSES)
    for w in feats(t):
        if w in model:
            for i, x in enumerate(model[w]):
                s[i] += x
    order = sorted(range(len(s)), key=lambda i: -s[i])
    return CLASSES[order[0]], s[order[0]] - s[order[1]]


m = train(rows[:cut])
for margin in (0, 10, 20):
    tp, fp, fn, used = collections.Counter(), collections.Counter(), collections.Counter(), 0
    test = rows[cut:]
    for t, e, _ in test:
        g, d = predict(m, t)
        if d < margin:
            continue
        used += 1
        if g == e:
            tp[e] += 1
        else:
            fp[g] += 1
            fn[e] += 1
    print(f"margin>={margin}: coverage={used/len(test):.2f} accuracy={sum(tp.values())/used:.3f} precision=" +
          " ".join(f"{c}:{tp[c]/max(1, tp[c]+fp[c]):.2f}" for c in CLASSES) + " recall=" +
          " ".join(f"{c}:{tp[c]/max(1, tp[c]+fn[c]):.2f}" for c in CLASSES))
print("majority baseline", round(max(collections.Counter(e for _, e, _ in rows[cut:]).values()) / len(rows[cut:]), 3))
final = train(rows)
json.dump({"classes": CLASSES, "weights": final}, open(os.path.join(OUT, "emotion.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))

print({f: os.path.getsize(os.path.join(OUT, f)) // 1024 for f in os.listdir(OUT)}, "KB")
