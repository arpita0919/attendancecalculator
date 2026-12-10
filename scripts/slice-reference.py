"""Slice the reference collage sheets into standalone PNG elements.
usage: python3 slice.py <reference-dir> <out-dir>"""
import sys, os, json, shutil
from collections import deque
import numpy as np
from PIL import Image

REF, OUT = sys.argv[1], sys.argv[2]
EL = os.path.join(OUT, "elements")
os.makedirs(EL, exist_ok=True)
AERO = Image.open(os.path.join(REF, "#stickers #frutigeraero #aesthetic #stickerpack #cute.jpeg")).convert("RGB")
RETRO = Image.open(os.path.join(REF, "_ (3).jpeg")).convert("RGB")
shutil.copy(os.path.join(REF, "frutiger aero windows xp.jpeg"), os.path.join(OUT, "bliss.jpg"))
shutil.copy(os.path.join(REF, "#stickers #frutigeraero #aesthetic #stickerpack #cute.jpeg"), os.path.join(OUT, "sheet-aero-stickers.jpg"))
shutil.copy(os.path.join(REF, "_ (3).jpeg"), os.path.join(OUT, "sheet-retro-desktop.jpg"))

manifest = {}

def save(name, im, pixel=False):
    p = os.path.join(EL, name + ".png")
    im.save(p, optimize=True)
    manifest[name] = {"src": f"/reference/elements/{name}.png", "w": im.width, "h": im.height, "pixel": pixel}

def largest_component(alpha):
    H, W = alpha.shape
    on = alpha > 40
    lab = np.zeros((H, W), np.int32); best, best_n = 0, 0; n = 0
    for y in range(H):
        for x in range(W):
            if on[y, x] and not lab[y, x]:
                n += 1; q = deque([(y, x)]); lab[y, x] = n; c = 0
                while q:
                    cy, cx = q.popleft(); c += 1
                    for ny in (cy - 1, cy, cy + 1):
                        for nx in (cx - 1, cx, cx + 1):
                            if 0 <= ny < H and 0 <= nx < W and on[ny, nx] and not lab[ny, nx]:
                                lab[ny, nx] = n; q.append((ny, nx))
                if c > best_n: best, best_n = n, c
    keep = lab == best
    # keep soft edge pixels that touch the kept blob
    grown = keep.copy()
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            grown |= np.roll(np.roll(keep, dy, 0), dx, 1)
    return np.where(grown, alpha, 0)

def cutout(sheet, box, name, pixel=False, thresh=226, pad=2, keep_largest=True, extra_mask=None):
    x0, y0, x1, y1 = box
    im = sheet.crop((max(0, x0 - pad), max(0, y0 - pad), x1 + pad + 1, y1 + pad + 1))
    a = np.asarray(im).astype(int)
    H, W, _ = a.shape
    lo = a.min(axis=2); hi = a.max(axis=2)
    whiteish = (lo > thresh) & (hi - lo < 28)
    bg = np.zeros((H, W), bool); q = deque()
    for x in range(W):
        for y in (0, H - 1):
            if whiteish[y, x] and not bg[y, x]: bg[y, x] = True; q.append((y, x))
    for y in range(H):
        for x in (0, W - 1):
            if whiteish[y, x] and not bg[y, x]: bg[y, x] = True; q.append((y, x))
    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy + 1, cx), (cy - 1, cx), (cy, cx + 1), (cy, cx - 1)):
            if 0 <= ny < H and 0 <= nx < W and whiteish[ny, nx] and not bg[ny, nx]:
                bg[ny, nx] = True; q.append((ny, nx))
    alpha = np.where(bg, 0, 255).astype(int)
    # feather: opaque pixels next to background fade by whiteness (kills JPEG halo)
    edge = np.zeros_like(bg)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            edge |= np.roll(np.roll(bg, dy, 0), dx, 1)
    edge &= ~bg
    fade = np.clip((255 - lo) * 255 // max(1, 255 - 180), 60, 255)
    alpha = np.where(edge, np.minimum(alpha, fade), alpha)
    if extra_mask is not None:
        alpha = np.where(extra_mask(a), alpha, 0)
    if keep_largest:
        alpha = largest_component(alpha)
    rgba = np.dstack([a, alpha]).astype(np.uint8)
    out = Image.fromarray(rgba, "RGBA")
    bb = out.getbbox()
    save(name, out.crop(bb) if bb else out, pixel)

def rect(sheet, box, name, pixel=True):
    im = sheet.crop((box[0], box[1], box[2] + 1, box[3] + 1)).convert("RGBA")
    save(name, im, pixel)
    return im

# ── Aero sticker sheet (glossy, smooth) ──
for name, box, px in [
    ("star", (508, 11, 658, 173), False), ("jellyfish", (361, 19, 506, 203), False),
    ("globe-monitor", (23, 150, 199, 326), True), ("earth-globe", (450, 173, 658, 381), False),
    ("cd-player-blue", (228, 198, 446, 318), False), ("ramune", (20, 290, 91, 541), False),
    ("boombox-silver", (244, 321, 476, 512), False), ("recycle-bin-mesh", (95, 339, 237, 518), False),
    ("msn-buddies", (475, 396, 664, 584), False), ("clover", (352, 515, 499, 709), False),
    ("chair-green", (102, 523, 391, 791), False), ("globe-small", (19, 578, 92, 658), True),
    ("nokia", (543, 604, 663, 882), False), ("lg-phone", (16, 668, 124, 954), False),
    ("itunes-mini-player", (377, 715, 530, 778), False), ("cd-music-note", (369, 780, 537, 942), False),
    ("flip-phone-silver", (543, 896, 652, 1164), False), ("msn-glass", (369, 953, 547, 1179), False),
]:
    cutout(AERO, box, name, px)
rect(AERO, (140, 798, 359, 944), "bliss-mini", False)
rect(AERO, (15, 958, 366, 1179), "eco-island", False)

# MSN buddies: separate the green (front) buddy by hue; blue buddy = blue pixels only.
def not_blue_buddy(a):
    yy, xx = np.indices(a.shape[:2])
    behind_head = (xx < 70) & (yy < 82)          # the blue buddy's head, in crop coords
    blue = (a[..., 2] > a[..., 1] + 4)
    return ~blue & ~behind_head
cutout(AERO, (475, 396, 664, 584), "msn-green", extra_mask=not_blue_buddy)
# Aqua buddy: the same green buddy artwork, hue-rotated into aqua.
g = Image.open(os.path.join(EL, "msn-green.png")).convert("RGBA")
hsv = np.asarray(g.convert("RGB").convert("HSV")).copy()
hsv[..., 0] = (hsv[..., 0].astype(int) + 64) % 256
aq = Image.fromarray(hsv, "HSV").convert("RGB"); aq.putalpha(g.getchannel("A"))
save("msn-aqua", aq, False)

# ── WMP 11 bar ──
wmp = AERO.crop((25, 35, 344, 134)).copy()
w = np.asarray(wmp).copy()
ox, oy = 25, 35
for y in range(42 - oy, 73 - oy):
    w[y, 48 - ox:68 - ox] = w[y, 38 - ox]          # bar background left of the track
    w[y, 68 - ox:106 - ox] = w[y, 160 - ox]        # track interior under the old thumb
wmp_blank = Image.fromarray(w).convert("RGBA")
save("wmp-bar", wmp_blank, False)
cutout(AERO, (52, 44, 103, 70), "wmp-thumb", thresh=250, keep_largest=False, pad=0)
for name, box in [("wmp-play", (66, 79, 118, 132)), ("wmp-stop", (128, 87, 169, 129)), ("wmp-prev", (203, 87, 243, 129)),
                  ("wmp-rewind", (253, 87, 293, 129)), ("wmp-next", (303, 87, 341, 129))]:
    rect(AERO, box, name, False)

# ── Retro desktop sheet (pixel art) ──
for name, box, px in [
    ("computer", (457, 37, 581, 166), True), ("keyboard", (19, 40, 455, 242), True), ("cd-disc", (592, 43, 660, 112), False),
    ("boombox", (540, 159, 663, 262), False), ("recycle-bin-pixel", (577, 432, 654, 517), True),
    ("notepad", (496, 509, 556, 566), True), ("flip-phone", (552, 528, 631, 671), False),
    ("blue-cat", (501, 762, 617, 911), False), ("ie-logo", (523, 918, 668, 1071), True),
    ("jewel-case", (393, 964, 506, 1064), False), ("pixel-mouse", (67, 1119, 124, 1180), True),
    ("love-bubble", (154, 1127, 260, 1172), True), ("paint-tools", (28, 527, 103, 811), True),
]:
    cutout(RETRO, box, name, px)
for name, box in [("help-window", (13, 260, 279, 521)), ("icon-extractor", (295, 258, 485, 402)), ("window-dialog", (538, 273, 672, 407)),
                  ("sound-recorder", (300, 417, 480, 516)), ("instagram-exe", (119, 528, 281, 811)), ("paint", (295, 528, 485, 811)),
                  ("recaptcha", (488, 686, 674, 742)), ("purrr", (30, 832, 213, 908)), ("key-caps", (233, 826, 483, 945)),
                  ("winamp", (25, 952, 383, 1085))]:
    rect(RETRO, box, name)

# Help Topics chrome pieces
rect(RETRO, (120, 263, 250, 274), "help-title-bg")
rect(RETRO, (254, 262, 277, 275), "help-title-buttons")
rect(RETRO, (255, 263, 264, 273), "help-btn-help")
rect(RETRO, (265, 263, 276, 273), "help-btn-close")
for name, box in [("help-tab-contents", (22, 277, 56, 292)), ("help-tab-index", (56, 279, 80, 292)), ("help-tab-find", (80, 279, 106, 292)),
                  ("help-btn-open", (129, 498, 176, 516)), ("help-btn-print", (178, 498, 225, 516)), ("help-btn-cancel", (227, 498, 274, 516))]:
    rect(RETRO, box, name)

# Purrr dialog pieces
rect(RETRO, (30, 832, 62, 845), "purrr-title-left")
rect(RETRO, (70, 833, 190, 844), "purrr-title-bg")
rect(RETRO, (201, 832, 213, 845), "purrr-close")
rect(RETRO, (63, 851, 93, 877), "purrr-cat")
rect(RETRO, (63, 882, 116, 901), "purrr-yes")
rect(RETRO, (129, 882, 181, 901), "purrr-yes-i-do")

# Window "?????" dialog with the question marks erased
wd = np.asarray(RETRO.crop((538, 273, 673, 408))).copy()
face = wd[60, 30].copy()
wd[322 - 273:354 - 273, 560 - 538:640 - 538] = face
def clear_white_border(arr):
    """Make sheet-white pixels reachable from the edges transparent (keeps the window's own fills)."""
    H, W, _ = arr.shape
    lo = arr.min(axis=2).astype(int); hi = arr.max(axis=2).astype(int)
    white = (lo > 232) & (hi - lo < 20)
    bg = np.zeros((H, W), bool); q = deque((y, x) for y in range(H) for x in (0, W - 1) if white[y, x])
    q.extend((y, x) for x in range(W) for y in (0, H - 1) if white[y, x])
    for y, x in q: bg[y, x] = True
    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy + 1, cx), (cy - 1, cx), (cy, cx + 1), (cy, cx - 1)):
            if 0 <= ny < H and 0 <= nx < W and white[ny, nx] and not bg[ny, nx]:
                bg[ny, nx] = True; q.append((ny, nx))
    return np.dstack([arr, np.where(bg, 0, 255)]).astype(np.uint8)
save("window-dialog-blank", Image.fromarray(clear_white_border(wd), "RGBA"), True)
rect(RETRO, (577, 361, 624, 391), "window-ok")
rect(RETRO, (636, 296, 653, 311), "window-close")

# Winamp with fields blanked so live text can sit on top
wa = np.asarray(RETRO.crop((25, 952, 384, 1086))).copy()
X, Y = 25, 952
def fill(x0, y0, x1, y1, src):
    wa[y0 - Y:y1 - Y, x0 - X:x1 - X] = wa[src[1] - Y, src[0] - X]
fill(168, 966, 378, 981, (200, 973))       # song title LCD
fill(168, 989, 222, 1002, (220, 995))      # 262Kbps
fill(228, 989, 296, 1002, (290, 995))      # 44KHz
fill(303, 989, 378, 1002, (376, 995))      # Mono / Stereo
for yy in range(1030, 1045):                 # seek thumb: copy each row from the empty trough
    wa[yy - Y, 44 - X:86 - X] = wa[yy - Y, 200 - X]
# visualiser: mirror the icy left half over the "KEY" lettering
vx0, vx1, vy0, vy1 = 36 - X, 159 - X, 967 - Y, 1023 - Y
mid = (vx0 + vx1) // 2
wa[vy0:vy1, mid:vx1] = wa[vy0:vy1, vx0:vx0 + (vx1 - mid)][:, ::-1]
save("winamp-blank", Image.fromarray(wa).convert("RGBA"), True)
rect(RETRO, (45, 1032, 82, 1042), "winamp-seek-thumb")

# Sound Recorder with title text, readouts and slider thumb blanked
sr = np.asarray(RETRO.crop((300, 417, 481, 517))).copy()
X, Y = 300, 417
def sfill(x0, y0, x1, y1, src):
    sr[y0 - Y:y1 - Y, x0 - X:x1 - X] = sr[src[1] - Y, src[0] - X]
for yy in range(419, 430):                  # "Logoff - Sound Recorder" title text
    sr[yy - Y, 312 - X:441 - X] = sr[yy - Y, 441 - X]
sfill(309, 449, 344, 470, (342, 459))      # Position readout
sfill(437, 449, 473, 470, (472, 459))      # Length readout
for yy in range(476, 494):                  # slider thumb: copy each row from the bare groove
    sr[yy - Y, 309 - X:324 - X] = sr[yy - Y, 340 - X]
save("sound-recorder-blank", Image.fromarray(sr).convert("RGBA"), True)
rect(RETRO, (311, 477, 320, 492), "sound-thumb")

json.dump(manifest, open(os.path.join(OUT, "elements", "manifest.json"), "w"), indent=1)
print(len(manifest), "elements")
