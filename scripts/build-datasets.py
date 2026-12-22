"""Build the compact data assets in src/data from two public Uzbek datasets.

  uznlp-uz/UzEDSA (CC-BY-4.0)                -> emotion.json (word weights)
  MLDataScientist/oasst2_uzbek (Apache-2.0)  -> quiz-texts.json (question/answer texts for the daily quiz)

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

# ---------- quiz texts ----------
import pyarrow.parquet as pq

T = {r["message_id"]: r for r in pq.read_table(os.path.join(SRC, "oasst.parquet"), columns=["message_id", "parent_id", "text", "role", "rank", "deleted", "detoxify"]).to_pylist()}
kids = collections.defaultdict(list)
for r in T.values():
    if r["role"] == "assistant" and not r["deleted"]:
        kids[r["parent_id"]].append(r)
ASK = re.compile(r"^(nima|nega|nima uchun|qanday qilib|qachon|qaysi|kim|qayer|nechta|qancha|eng )|\b(nima|nimaga|nega|nima uchun|qachon|qaysi|kim|kimlar|qayerda|nechta|qancha|necha)\b", re.I)
SKIP = re.compile(r"open assistant|assistant|chatgpt|gpt|openai|sun.?iy intellekt|yoz(ing|ib|sang)|kod|python|java|script|linux|html|css|sql|server|algoritm|dastur|funksiya|"
                  r"din|xudo|allo|islom|xristian|injil|bibliya|quron|yahud|siyosat|prezident|saylov|partiya|kommun|kapital|urush|natsist|gitler|putin|tramp|rossiya|ukraina|isroil|falastin|"
                  r"jins|seks|gey|lgbt|narkot|marixuana|spirtli|alkogol|qurol|bomba|suiqasd|o.z joniga|o.ldir|depress|kasallik|dori|simptom|investits|kripto|aksiya|"
                  r"sen kimsan|siz kimsiz|menga yordam|tavsiya|hikoya|she.r|salom|iltimos|ro.yxat", re.I)
quiz = []
for q in T.values():
    if q["role"] != "prompter" or q["parent_id"] or q["deleted"]:
        continue
    a = sorted(kids.get(q["message_id"], []), key=lambda x: (x["rank"] is None, x["rank"] or 0))
    if not a:
        continue
    qt, at = q["text"].strip(), a[0]["text"].strip()
    if not (12 <= len(qt) <= 130 and qt.endswith("?") and 220 <= len(at) <= 1100) or not ASK.search(qt) or SKIP.search(qt) or SKIP.search(at[:400]):
        continue
    if re.search(r"```|https?:|[{}<>|]", at) or re.search(r"[А-Яа-я]{4,}", qt + at):
        continue
    tox = q["detoxify"] or {}
    if any((v or 0) > 0.1 for v in tox.values() if isinstance(v, (int, float))):
        continue
    quiz.append({"id": q["message_id"][:8], "q": qt, "a": re.sub(r"\s+", " ", at)[:900]})
random.shuffle(quiz)
json.dump(quiz[:700], open(os.path.join(OUT, "quiz-texts.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("quiz", len(quiz))
for x in quiz[:18]:
    print("-", x["q"], "=>", x["a"][:90])
print({f: os.path.getsize(os.path.join(OUT, f)) // 1024 for f in os.listdir(OUT)}, "KB")
