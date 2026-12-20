"""Expand a Hunspell dictionary into the flat word list the spell checker embeds.
usage: python gen_words.py en_US.aff en_US.dic crates/core/data/words.txt
A trailing '*' marks a root word (ranked higher), '!' marks never-suggest."""
import re, sys

aff, dic, out = sys.argv[1:4]
rules, cross, nosuggest = {}, {}, None
for line in open(aff, encoding="utf-8"):
    p = line.split()
    if not p:
        continue
    if p[0] == "NOSUGGEST":
        nosuggest = p[1]
    if p[0] in ("SFX", "PFX"):
        if len(p) == 4 and p[2] in "YN" and p[3].isdigit():
            cross[p[1]] = p[2] == "Y"
        elif len(p) >= 5:
            strip = "" if p[2] == "0" else p[2]
            add = p[3].split("/")[0]
            add = "" if add == "0" else add
            pat = p[4]
            rx = re.compile((pat + "$") if p[0] == "SFX" else ("^" + pat))
            rules.setdefault(p[1], []).append((p[0], strip, add, rx))

def apply(word, rule):
    kind, strip, add, rx = rule
    if not rx.search(word):
        return None
    if kind == "SFX":
        return word[: len(word) - len(strip)] + add if word.endswith(strip) else None
    return add + word[len(strip):] if word.startswith(strip) else None

words = {}
for line in open(dic, encoding="utf-8").read().splitlines()[1:]:
    word, _, flags = line.strip().partition("/")
    if not word or any(c.isdigit() for c in word):
        continue
    bad = nosuggest is not None and nosuggest in flags
    words[word] = "!" if bad else "*"
    suffixed = []
    for f in flags:
        for r in rules.get(f, []):
            if r[0] == "SFX":
                n = apply(word, r)
                if n:
                    words.setdefault(n, "!" if bad else "")
                    if cross.get(f):
                        suffixed.append(n)
    for f in flags:
        for r in rules.get(f, []):
            if r[0] == "PFX":
                for base in [word] + (suffixed if cross.get(f) else []):
                    n = apply(base, r)
                    if n:
                        words.setdefault(n, "!" if bad else "")
with open(out, "w", encoding="utf-8") as fh:
    fh.write("\n".join(w + words[w] for w in sorted(words)))
print(len(words), "words")
