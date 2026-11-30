"""Ajusta el proyecto Android generado por Capacitor: sin copias de seguridad ni tráfico sin cifrar, no depurable, ícono y color de la app."""
import pathlib, re
from PIL import Image, ImageDraw

AQUI = pathlib.Path(__file__).parent
RES = AQUI / 'android' / 'app' / 'src' / 'main' / 'res'
MANIFEST = AQUI / 'android' / 'app' / 'src' / 'main' / 'AndroidManifest.xml'
GRADLE = AQUI / 'android' / 'app' / 'build.gradle'
FUENTE = AQUI.parent.parent / 'public' / 'icons' / 'icon-512.png'
GOLD = (232, 200, 143, 255)

m = MANIFEST.read_text(encoding='utf-8')
m = re.sub(r'android:allowBackup="[^"]*"', 'android:allowBackup="false"', m)
if 'usesCleartextTraffic' not in m:
    m = m.replace('<application', '<application android:usesCleartextTraffic="false"', 1)
MANIFEST.write_text(m, encoding='utf-8')

g = GRADLE.read_text(encoding='utf-8')
if 'debuggable false' not in g:
    g = re.sub(r'buildTypes\s*\{', 'buildTypes {\n        debug {\n            debuggable false\n        }', g, count=1)
GRADLE.write_text(g, encoding='utf-8')


def marca(size, escala):
    S = size * 4
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pts = [(14, 44), (26, 30), (35, 38), (50, 18)]
    k = S / 64 * escala
    P = [((x - 32) * k + S / 2, (y - 31) * k + S / 2) for x, y in pts]
    w = int(5 * k)
    d.line(P, fill=GOLD, width=w, joint='curve')
    for x, y in (P[0], P[-1]):
        d.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill=GOLD)
    return img.resize((size, size), Image.LANCZOS)


DENS = {'mdpi': (48, 108), 'hdpi': (72, 162), 'xhdpi': (96, 216), 'xxhdpi': (144, 324), 'xxxhdpi': (192, 432)}
base = Image.open(FUENTE).convert('RGBA')
for dn, (legacy, adaptive) in DENS.items():
    carpeta = RES / f'mipmap-{dn}'
    if not carpeta.exists():
        continue
    sq = base.resize((legacy, legacy), Image.LANCZOS)
    sq.save(carpeta / 'ic_launcher.png')
    mask = Image.new('L', (legacy, legacy), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, legacy - 1, legacy - 1], fill=255)
    redondo = Image.new('RGBA', (legacy, legacy), (0, 0, 0, 0))
    redondo.paste(sq, (0, 0), mask)
    redondo.save(carpeta / 'ic_launcher_round.png')
    marca(adaptive, 0.62).save(carpeta / 'ic_launcher_foreground.png')
(RES / 'values').mkdir(parents=True, exist_ok=True)
(RES / 'values' / 'ic_launcher_background.xml').write_text('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#06070A</color>\n</resources>\n', encoding='utf-8')
print('proyecto Android ajustado')
