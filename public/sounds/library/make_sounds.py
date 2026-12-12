"""VaultCast alert sound pack — original synthesized sounds. Made by ToadFx."""
import numpy as np
from scipy.signal import fftconvolve, butter, sosfilt
import subprocess, os, wave

SR = 44100
OUT = '/home/claude/sfx/out'
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(7)

def t(d): return np.arange(int(SR * d)) / SR
def env(n, a=0.005, r=0.5, d=None):
    """attack + exponential decay envelope"""
    x = np.arange(n) / SR
    e = np.minimum(1, x / max(a, 1e-4))
    return e * np.exp(-x / r)
def place(buf, sig, at):
    i = int(at * SR)
    if i >= len(buf): return
    j = min(len(buf), i + len(sig))
    sig = sig[:j - i].copy(); f = min(len(sig), int(SR * 0.03)); sig[-f:] *= np.linspace(1, 0, f) ** 2   # no clicks at note ends
    buf[i:j] += sig
def note(f): return 440 * 2 ** ((f - 69) / 12)

def bell(freq, dur=1.6, decay=0.45, bright=1.0):
    """FM bell: clean modern chime"""
    x = t(dur)
    mod = np.sin(2 * np.pi * freq * 3.5 * x) * bright * 2.2 * np.exp(-x / 0.25)
    s = np.sin(2 * np.pi * freq * x + mod)
    s += 0.35 * np.sin(2 * np.pi * freq * 2 * x) * np.exp(-x / 0.18)
    return s * env(len(x), 0.002, decay)

def pluck(freq, dur=0.5, decay=0.12):
    x = t(dur)
    s = np.sign(np.sin(2 * np.pi * freq * x)) * 0.35 + np.sin(2 * np.pi * freq * x)
    s = sosfilt(butter(2, min(9000, freq * 6) / (SR / 2), 'low', output='sos'), s)
    return s * env(len(x), 0.002, decay)

def sparkle(dur=1.2, count=26, lo=2400, hi=6000, start=0.0, spread=0.8):
    buf = np.zeros(int(SR * (max(dur, start + spread) + 0.6)))
    for k in range(count):
        f = rng.uniform(lo, hi)
        place(buf, np.sin(2 * np.pi * f * t(0.25)) * env(int(SR * .25), 0.001, 0.05) * rng.uniform(.15, .4),
              start + rng.uniform(0, spread))
    return buf

def noise_sweep(dur, f0, f1, q=0.6):
    """filtered noise whoosh, center moving f0 -> f1"""
    n = int(SR * dur); out = np.zeros(n); x = rng.standard_normal(n)
    blk = 512
    for i in range(0, n, blk):
        p = i / n
        fc = f0 * (f1 / f0) ** p
        lo, hi = max(40, fc * (1 - q / 2)), min(SR / 2 - 100, fc * (1 + q / 2))
        sos = butter(2, [lo / (SR / 2), hi / (SR / 2)], 'band', output='sos')
        out[i:i + blk] = sosfilt(sos, x[max(0, i - 2048):i + blk])[-len(out[i:i + blk]):]
    shape = np.sin(np.pi * np.linspace(0, 1, n)) ** 1.5
    return out * shape

def reverb(sig, size=1.6, mix=0.25, damp=6000):
    ir_n = int(SR * size)
    ir = rng.standard_normal(ir_n) * np.exp(-np.arange(ir_n) / (SR * size / 5))
    ir = sosfilt(butter(1, damp / (SR / 2), 'low', output='sos'), ir)
    ir /= np.sqrt(np.sum(ir ** 2))
    wet = fftconvolve(sig, ir)[:len(sig) + ir_n]
    dry = np.pad(sig, (0, ir_n))[:len(wet)]

    return dry * (1 - mix) + wet * mix

def finish(sig, name, tail=0.0, gain_db=-1.0):
    sig = sosfilt(butter(2, 40 / (SR / 2), 'high', output='sos'), sig)
    # trim silence at end, fade
    thr = np.max(np.abs(sig)) * 0.002
    last = np.nonzero(np.abs(sig) > thr)[0][-1]
    sig = sig[:min(len(sig), last + int(SR * 0.05))]
    fade = int(SR * 0.04); sig[-fade:] *= np.linspace(1, 0, fade)
    sig = np.tanh(sig / np.max(np.abs(sig)) * 1.15)          # gentle glue
    sig = sig / np.max(np.abs(sig)) * 10 ** (gain_db / 20)
    st = np.stack([sig, np.roll(sig, int(SR * 0.0009))], 1)  # tiny width
    pcm = (st * 32767).astype(np.int16)
    wav = f'{OUT}/{name}.wav'
    with wave.open(wav, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-codec:a', 'libmp3lame', '-b:a', '192k', f'{OUT}/{name}.mp3'], check=True)
    print(f'{name}: {len(sig)/SR:.2f}s')

# 1. FOLLOW — bright "ding-ding", rising fifth
def follow():
    b = np.zeros(int(SR * 2.2))
    place(b, bell(note(84), 1.6, 0.42), 0.0)
    place(b, bell(note(91), 1.8, 0.55) * 0.9, 0.13)
    place(b, sparkle(0.4, 8, 5000, 8000, 0.15, 0.3) * 0.5, 0)
    finish(reverb(b, 1.4, 0.22), 'follow')

# 2. SUB — level-up arpeggio with shimmer
def sub():
    b = np.zeros(int(SR * 3.0))
    seq = [72, 76, 79, 83, 84, 88]
    for i, m in enumerate(seq):
        place(b, pluck(note(m), 0.6, 0.18) * 0.55, i * 0.075)
        place(b, bell(note(m + 12), 1.2, 0.35) * 0.25, i * 0.075)
    place(b, (bell(note(84), 2.2, 0.9) + bell(note(88), 2.2, 0.9) * .8 + bell(note(91), 2.2, 0.9) * .7) * 0.5, 0.48)
    place(b, sparkle(1.4, 40, 3000, 7500, 0.45, 1.1) * 0.6, 0)
    finish(reverb(b, 2.0, 0.3), 'sub')

# 3. GIFT SUBS — magical glissando + bell cluster
def giftsub():
    b = np.zeros(int(SR * 3.2))
    for i, m in enumerate(range(72, 100, 2)):
        place(b, bell(note(m), 0.7, 0.16, 0.6) * 0.3, i * 0.035)
    for m, d in [(84, 0.0), (88, 0.06), (91, 0.12), (96, 0.18)]:
        place(b, bell(note(m), 2.4, 1.0) * 0.45, 0.55 + d)
    place(b, sparkle(2.0, 70, 3500, 9000, 0.4, 1.6) * 0.55, 0)
    finish(reverb(b, 2.4, 0.33), 'giftsub')

# 4. CHEER — coin/bits cascade
def cheer():
    b = np.zeros(int(SR * 2.4))
    steps = 14
    for i in range(steps):
        f = note(76 + (i % 7) * 2 + (i // 7) * 12)
        x = t(0.09)
        s = np.sign(np.sin(2 * np.pi * f * x)) * env(len(x), 0.001, 0.035)
        s2 = np.sign(np.sin(2 * np.pi * f * 1.5 * x[:len(x)//2])) * env(len(x)//2, 0.001, 0.02)
        place(b, s * 0.35, i * 0.055)
        place(b, s2 * 0.25, i * 0.055 + 0.03)
    place(b, bell(note(96), 1.3, 0.5) * 0.6, steps * 0.055)
    b = sosfilt(butter(2, 7000 / (SR / 2), 'low', output='sos'), b)
    finish(reverb(b, 1.2, 0.18), 'cheer')

# 5. RAID — whoosh, boom, brass-style chord stab
def raid():
    b = np.zeros(int(SR * 3.4))
    place(b, noise_sweep(0.9, 300, 6000) * 0.8, 0.0)
    x = t(1.6)
    boom = np.sin(2 * np.pi * (55 + 70 * np.exp(-x / 0.06)) * x) * env(len(x), 0.002, 0.45)
    place(b, boom * 1.2, 0.85)
    def brass(m, d=1.6):
        y = t(d); f = note(m); s = np.zeros_like(y)
        for h in range(1, 9): s += np.sin(2 * np.pi * f * h * y + 0.3 * h) / h
        s = sosfilt(butter(2, 2200 / (SR / 2), 'low', output='sos'), s)
        return s * env(len(y), 0.02, 0.6)
    for m in (55, 62, 67, 71, 74):
        place(b, brass(m) * 0.35, 0.86)
    place(b, sparkle(1.0, 25, 3000, 7000, 0.9, 0.8) * 0.4, 0)
    finish(reverb(b, 2.2, 0.28, 4500), 'raid')

# 6. SUPER CHAT / TIP — "cha-ching"
def superchat():
    b = np.zeros(int(SR * 2.2))
    clk = rng.standard_normal(int(SR * 0.05)) * env(int(SR * 0.05), 0.0005, 0.008)
    clk = sosfilt(butter(2, [2500 / (SR / 2), 9000 / (SR / 2)], 'band', output='sos'), clk)
    place(b, clk * 1.5, 0.0)
    place(b, clk * 1.2, 0.07)
    place(b, bell(note(88), 1.4, 0.4, 1.3) * 0.7, 0.14)
    place(b, bell(note(93), 1.8, 0.6, 1.3) * 0.75, 0.24)
    shimmer = sparkle(0.9, 30, 4500, 9000, 0.25, 0.6) * 0.55
    place(b, shimmer, 0)
    finish(reverb(b, 1.5, 0.22), 'superchat')

# 7. GIFT (TikTok gifts) — bubbly pop + bouncy plucks
def gift():
    b = np.zeros(int(SR * 1.8))
    x = t(0.12)
    pop = np.sin(2 * np.pi * (300 + 900 * (1 - np.exp(-x / 0.02))) * x) * env(len(x), 0.001, 0.03)
    place(b, pop * 0.9, 0)
    for i, m in enumerate([79, 83, 86, 91]):
        y = t(0.3); f = note(m) * (1 + 0.04 * np.exp(-y / 0.02))
        s = np.sin(2 * np.pi * f * y) * env(len(y), 0.002, 0.09)
        place(b, s * 0.6, 0.08 + i * 0.07)
    place(b, bell(note(91), 1.0, 0.35) * 0.4, 0.36)
    place(b, sparkle(0.6, 14, 4000, 8000, 0.3, 0.4) * 0.45, 0)
    finish(reverb(b, 1.0, 0.18), 'gift')

for fn in (follow, sub, giftsub, cheer, raid, superchat, gift):
    fn()
