"""Acha em que momento da prévia aparece cada foto original (para escrever templates/originais). Só leitura.
Uso: python3 scripts/achar_originais.py previa.mp4 dados.json   (dados.json sai de scripts/dados-originais.ts)"""
import json, subprocess, sys, urllib.parse, urllib.request, time
import cv2, numpy as np
from concurrent.futures import ThreadPoolExecutor

previa, dados = sys.argv[1], json.load(open(sys.argv[2]))
UA = {"User-Agent": "DarkStudioBot/1.0 (https://github.com/jeanptoledo/app-dark-channel)"}
PASSO = 1.0
sift = cv2.SIFT_create(1200)

def baixar(o):
    if o.startswith("File:"):
        u = "https://commons.wikimedia.org/wiki/Special:FilePath/" + urllib.parse.quote(o[5:]) + "?width=960"
    elif o.startswith("curada:"):
        return o, None
    else:
        return o, None
    for n in range(5):
        try:
            b = urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=40).read()
            return o, cv2.imdecode(np.frombuffer(b, np.uint8), cv2.IMREAD_GRAYSCALE)
        except Exception:
            time.sleep(3 * (n + 1))
    return o, None

with ThreadPoolExecutor(2) as ex:
    fotos = [(o, im) for o, im in ex.map(baixar, dados["origens"])]
marcas = [(o, sift.detectAndCompute(im, None)) for o, im in fotos if im is not None]
for o, im in fotos:
    if im is None and not o.startswith("curada:"): print("MAP sem download:", o)

cap = cv2.VideoCapture(previa)
fps = cap.get(cv2.CAP_PROP_FPS); total = cap.get(cv2.CAP_PROP_FRAME_COUNT) / fps
quadros, t = [], PASSO / 2
while t < total:
    cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000); ok, q = cap.read()
    if not ok: break
    quadros.append((t, cv2.cvtColor(q, cv2.COLOR_BGR2GRAY))); t += PASSO

def melhor(tq):
    t, q = tq
    h = q.shape[0]; mascara = np.zeros_like(q); mascara[int(.05 * h):int(.83 * h)] = 255
    k, d = sift.detectAndCompute(q, mascara)
    res = ("", 0)
    if d is None or len(k) < 8: return t, *res, 0 if d is None else len(k)
    for o, (kf, df) in marcas:
        if df is None: continue
        bons = [a for a, b in (p for p in cv2.BFMatcher().knnMatch(d, df, k=2) if len(p) == 2) if a.distance < .72 * b.distance]
        if len(bons) < 10: continue
        H, m = cv2.findHomography(np.float32([k[a.queryIdx].pt for a in bons]), np.float32([kf[a.trainIdx].pt for a in bons]), cv2.RANSAC, 4)
        n = int(m.sum()) if m is not None else 0
        if n > max(res[1], 11): res = (o, n)
    return t, *res, len(k)

# Tempo aproximado de cada cena, pelas letras da narração (com 2,8 s de cartão nos capítulos depois da abertura).
pesos = np.array([len(c["narracao"]) for c in dados["cenas"]], float); extra = np.array([2.8 if c["cartao"] else 0 for c in dados["cenas"]])
fim = np.cumsum(pesos / pesos.sum() * (total - 5 - extra.sum()) + extra)
trechos = []
with ThreadPoolExecutor(4) as ex:
    for t, o, n, _ in ex.map(melhor, quadros):
        if trechos and trechos[-1][0] == o: trechos[-1][2] = t; trechos[-1][3] = max(trechos[-1][3], n)
        else: trechos.append([o, t, t, n])
for o, a, b, n in trechos:
    c = [int(np.searchsorted(fim, x)) + 1 for x in (a, b)]
    print(f"MAP {dados['id']} {a:6.1f}-{b:6.1f} cena~{c[0]}-{c[1]} {o or '-'} ({n})")
