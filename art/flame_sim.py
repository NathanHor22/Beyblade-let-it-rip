"""Small 2D fluid solver for fire, explosions and dust: gas rises, swirls, cools and thins out.

python art/flame_sim.py <out folder> <puff|stream|blast|dust> [seed] [frames] [size]
blast  an explosion: fire thrown outwards, turning to smoke.
dust   the same burst with no fire, lit from above.
puff   one gulp of fuel that flares, tears apart and dies. Particles play it once.
stream a steady flame that loops.
"""
import os, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

out, kind = sys.argv[1], sys.argv[2]
seed = int(sys.argv[3]) if len(sys.argv) > 3 else 1
frames = int(sys.argv[4]) if len(sys.argv) > 4 else 32
size = int(sys.argv[5]) if len(sys.argv) > 5 else 256
os.makedirs(out, exist_ok=True)
rng = np.random.default_rng(seed)

H, W = 256, 256
EXPOSURE = 0.85
COOL = {"stream": 0.0042, "blast": 0.0062}.get(kind, 0.0022)
yy, xx = np.mgrid[0:H, 0:W].astype(float)          # y grows upwards
ky, kx = np.meshgrid(np.fft.fftfreq(H) * 2 * np.pi, np.fft.fftfreq(W) * 2 * np.pi, indexing="ij")
k2 = kx**2 + ky**2; k2[0, 0] = 1


def noise(scale):
    n = gaussian_filter(rng.standard_normal((H, W)), scale, mode="wrap")
    return n / n.std()


def project(u, v):
    U, V = np.fft.fft2(u), np.fft.fft2(v)
    d = (kx * U + ky * V) / k2
    return np.real(np.fft.ifft2(U - kx * d)), np.real(np.fft.ifft2(V - ky * d))


def advect(q, u, v, dt, order=1):
    return map_coordinates(q, [yy - v * dt, xx - u * dt], order=order, mode="constant")


BURST = kind in ("blast", "dust")


def sim(layer):
    """Yields temperature fields for one thin sheet of flame."""
    u, v, T, F, D = (np.zeros((H, W)) for _ in range(5))
    cx = W / 2 + rng.uniform(-12, 12); r0 = rng.uniform(20, 28) if kind == "stream" else rng.uniform(22, 30)
    warm = 90 if kind == "stream" else 0
    steps = 4
    fade = frames if kind == "stream" else 0
    lump = noise(9)
    for f in range(warm + frames + fade):
        for s in range(steps):
            t = f + s / steps
            dt = 1.0
            push_u = push_v = 0
            if BURST:
                # Expanding gas: push outwards from several uneven points, fast then dying away.
                if t == 0:
                    pts = [(W / 2 + rng.normal(0, 11), H / 2 - 6 + rng.normal(0, 9), rng.uniform(0.6, 1.3)) for _ in range(5)]
                    for (px, py, q) in pts:
                        src = np.clip(1.25 - np.hypot(xx - px, yy - py) / (17 * q) + 0.3 * lump, 0, 1)
                        F = np.maximum(F, src * (0.55 + 0.35 * np.clip(noise(6), -1, 1))); T = np.maximum(T, src * (1.1 if kind == "blast" else 0)); D = np.maximum(D, src)
                k = np.exp(-t / 3.2) * (23 if kind == "blast" else 22)
                for (px, py, q) in pts:
                    d2 = (xx - px) ** 2 + (yy - py) ** 2 + 150
                    push_u = push_u + k * q * (xx - px) / d2; push_v = push_v + k * q * (yy - py) / d2
                    swell = np.exp(-d2 / 900) * np.exp(-t / 1.8) * 0.14
                    F += swell * (kind == "blast") * 0.5; D += swell
            elif kind == "stream" or t < 5:
                bx = cx + (6 * np.sin(t * 0.35 + layer) if kind == "stream" else 0)
                d = np.hypot((xx - bx) * 0.9, (yy - 46) * 1.25)
                src = np.clip(1.15 - d / r0 + 0.22 * lump, 0, 1)
                F = np.maximum(F, src * 1.0)
                T = np.maximum(T, src * 0.95)
                v += src * (0.30 if kind == "stream" else 0.95)
                if t < 5 and kind == "puff":
                    u += src * (xx - bx) / r0 * 0.05
                if kind == "stream" and s == 0 and f % 6 == 0:
                    lump = noise(9)
            burn = np.minimum(F, (0.045 if not BURST else 0.028) * dt) * (T > 0.12)
            if BURST:
                D = np.clip(D + burn * 1.3, 0, 2.2) * 0.988
                if s == 0:
                    n1 = noise(10); u += 0.5 * n1 * np.clip(D, 0, 1); v += 0.4 * noise(8) * np.clip(D, 0, 1)
                v += 0.012 * np.clip(D, 0, 1)
            F -= burn; T = np.clip(T + burn * 1.15, 0, 1.35)
            T -= dt * ((0.016 if kind == "stream" else 0.010) * T + 0.034 * T**3.2) + COOL
            T = np.clip(T, 0, None)
            v += dt * T * (0.16 if not BURST else 0.03)
            curl = np.gradient(v, axis=1) - np.gradient(u, axis=0)
            gy, gx = np.gradient(np.abs(curl)); m = np.hypot(gx, gy) + 1e-5
            u += dt * 0.42 * gy / m * curl; v -= dt * 0.42 * gx / m * curl
            if s == 0:
                a = noise(7); heat = np.clip(T * 2, 0, 1)
                u += 0.34 * a * heat; v += 0.24 * noise(6) * heat
            u, v = project(u, v); u *= 0.994; v *= 0.994
            a, b = u + push_u, v + push_v
            u, v, T, F, D = (advect(q, a, b, dt) for q in (u, v, T, F, D))
        if f >= warm:
            yield (T.copy(), D.copy())


def colour(T):
    """Heat to light. Thin cool edges are deep red, the core runs to pale yellow."""
    x = np.clip(T, 0, 1.3)[..., None]
    stops = np.array([0, .14, .30, .50, .72, 1.0, 1.3])
    cols = np.array([[0, 0, 0], [.10, .006, 0], [.55, .040, .002], [1.0, .17, .008], [1.25, .38, .03], [1.6, .72, .14], [2.0, 1.1, .40]])
    return np.concatenate([np.interp(x, stops, cols[:, c]) for c in range(3)], 2)


layers = [list(sim(i)) for i in range(4)]
for f in range(frames):
    light = np.zeros((H, W, 3))
    for L in layers:
        T = L[f][0]
        if kind == "stream":        # crossfade the tail into the head so it loops
            k = f / frames
            T = T * k + L[f + frames][0] * (1 - k)
        light += colour(T) * 0.52
    light = gaussian_filter(1 - np.exp(-light * EXPOSURE), (0.6, 0.6, 0))[::-1]
    shown = np.clip(light, 0, 1) ** (1 / 2.2)
    if kind == "stream":        # tips thin out before the top of the frame
        shown = shown * (np.clip(np.linspace(0, 1, H) / 0.55, 0, 1) ** 1.3)[:, None, None]
    a = shown.max(2)
    if BURST:       # smoke: thick where dense, bright on the side facing up, fading over its life
        D = sum(L[f][1] for L in layers) / len(layers)
        lit = np.clip(0.55 + 1.0 * (gaussian_filter(D, 3) - gaussian_filter(np.roll(D, -9, 0), 7)) + 0.30 * (gaussian_filter(D, 1) - gaussian_filter(D, 5)), 0.12, 1.2)[::-1]
        life = f / (frames - 1)
        fog = (1 - np.exp(-D * (2.6 if kind == "blast" else 1.9)))[::-1] * np.clip((1 - life) / 0.65, 0, 1) ** 1.1
        tone = (np.array([.23, .20, .18]) if kind == "blast" else np.array([.80, .78, .75])) * lit[..., None]
        fire = shown * (1 - 0.25 * fog[..., None])
        shown = np.clip(fire + tone * fog[..., None] * (1 - np.clip(a, 0, 1)[..., None] * 0.9), 0, 1)
        a = np.maximum(fog, a * 0.35)
        im = np.concatenate([np.clip(shown / np.maximum(a, 1e-3)[..., None], 0, 1), a[..., None]], 2)
        if kind == "blast":     # flames may be brighter than their own opacity, so store light and cover apart
            np.save(f"{out}/{f:03d}.npy", np.concatenate([shown, a[..., None]], 2).astype("float32"))
        Image.fromarray((np.clip(im, 0, 1) * 255).astype("uint8"), "RGBA").resize((size, size), Image.LANCZOS).save(f"{out}/{f:03d}.png")
        continue
    im = np.concatenate([shown / np.maximum(a, 1e-4)[..., None], a[..., None]], 2)
    Image.fromarray((np.clip(im, 0, 1) * 255).astype("uint8"), "RGBA").resize((size, size), Image.LANCZOS).save(f"{out}/{f:03d}.png")
print("done", kind)
