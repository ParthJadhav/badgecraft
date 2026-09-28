# Numerically evaluate the procedural environment (mirrors envGenerateFragment)
# to report the diffuse irradiance a front-facing surface receives.
import json, math, re, subprocess, sys
import numpy as np

src = open('src/environment.ts').read()
def parse_preset(name):
    body = src[src.index(f'  {name}: {{'):]
    body = body[: body.index('\n  },\n') + 4]
    col = lambda k: re.search(k + r": '(#[0-9a-f]{6})'", body).group(1)
    lights = []
    for m in re.finditer(r"\{ azimuth: (-?[\d.]+), elevation: (-?[\d.]+), size: (\[[^\]]+\]|[\d.]+),(?: shape: '(\w+)',)? intensity: ([\d.]+), color: '(#[0-9a-f]{6})', softness: ([\d.]+) \}", body):
        az, el, size, shape, inten, color, soft = m.groups()
        size = json.loads(size) if size.startswith('[') else [float(size)] * 2
        lights.append(dict(az=float(az), el=float(el), size=size, circle=shape == 'circle', i=float(inten), color=color, soft=float(soft)))
    return col('top'), col('horizon'), col('bottom'), lights

def lin(h):
    c = np.array([int(h[i:i+2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)

def env(name, d):
    top, hor, bot, lights = parse_preset(name)
    y = d[..., 1:2]
    col = np.where(y > 0, lin(hor) + (lin(top) - lin(hor)) * np.abs(y) ** 0.55, lin(hor) + (lin(bot) - lin(hor)) * np.abs(y) ** 0.4)
    for l in lights:
        az, el = math.radians(l['az']), math.radians(l['el'])
        c = np.array([math.sin(az) * math.cos(el), math.sin(el), math.cos(az) * math.cos(el)])
        up = np.array([0, 0, 1.0]) if abs(c[1]) > 0.99 else np.array([0, 1.0, 0])
        r = np.cross(up, c); r /= np.linalg.norm(r); u = np.cross(c, r)
        cd = d @ c
        p = np.stack([d @ r, d @ u], -1) / np.maximum(cd, 1e-3)[..., None]
        t = [math.tan(math.radians(min(s, 170)) / 2) for s in l['size']]
        e = np.linalg.norm(p, axis=-1) / t[0] if l['circle'] else ((np.abs(p[..., 0]) / t[0]) ** 8 + (np.abs(p[..., 1]) / t[1]) ** 8) ** 0.125
        s = max(l['soft'], 0.02)
        x = np.clip((e - (1 - s)) / s, 0, 1); m = 1 - x * x * (3 - 2 * x)
        m = np.where(cd > 0.02, m, 0)
        col = col + lin(l['color']) * l['i'] * m[..., None]
    return col

def irradiance(name, n, samples=200000):
    rng = np.random.default_rng(1)
    u1, u2 = rng.random(samples), rng.random(samples)
    phi = 2 * math.pi * u1; ct = np.sqrt(1 - u2); st = np.sqrt(u2)
    n = np.array(n, float); n /= np.linalg.norm(n)
    up = np.array([0, 0, 1.0]) if abs(n[2]) < 0.999 else np.array([1.0, 0, 0])
    t = np.cross(up, n); t /= np.linalg.norm(t); b = np.cross(n, t)
    d = (np.cos(phi) * st)[:, None] * t + (np.sin(phi) * st)[:, None] * b + ct[:, None] * n
    return env(name, d).mean(0)

def radiance(name, d):
    d = np.array(d, float); d /= np.linalg.norm(d)
    return env(name, d[None])[0]

for name in sys.argv[1:] or ['studio']:
    irr = irradiance(name, [0, 0, 1])
    lum = lambda c: float(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2])
    print(f"{name:8s} irradiance(+z) lum={lum(irr):.2f} rgb={np.round(irr, 2)}  reflect(+z) lum={lum(radiance(name, [0,0,1])):.2f}  up45 lum={lum(radiance(name,[0,0.7,0.7])):.2f}")
