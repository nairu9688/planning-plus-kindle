# Décode un firmware Kindle « SP01 / FB03 » (Recovery V2) : enveloppe signée, en-tête 131072 octets, contenu « munged » par la table gtop de KindleTool.
import re, sys
src = open(sys.argv[1]).read()
body = src[src.index("gtop[] = {"):]
body = body[:body.index("};")]
table = bytes(int(x, 16) for x in re.findall(r"0x([0-9A-Fa-f]{2})", body))
assert len(table) == 256, len(table)
fw, out = sys.argv[2], sys.argv[3]
with open(fw, "rb") as f, open(out, "wb") as o:
    d = f.read(4096)
    start = d.index(b"FB03") + 4 + 131068
    f.seek(start)
    while True:
        chunk = f.read(1 << 20)
        if not chunk: break
        o.write(chunk.translate(table))
print("payload from", start)
