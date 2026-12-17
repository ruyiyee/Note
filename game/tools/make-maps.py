"""Generate the two big maps (src/maps/carnival.ts and src/maps/trainYard.ts).

Each map is 112 x 80 tiles (5x the area of the first 50 x 36 maps): four 46 x 34
districts (the original small layout, mirrored so the districts differ), joined
by a cross of wide avenues through the middle. Every district gets its own
landmark. Radios, hatch spots, spawns and gates are then placed on free floor,
and the cages are spread out as far from each other as possible. The carnival
also gets four roller coaster stations (Y).

The train yard also gets an abandoned passenger train of four walk-in carriages (D doors).

Run:  python3 tools/make-maps.py   (from game/), then npm test.
"""
import os

QW, QH = 46, 34              # district interior size
AW, AH = 16, 10              # avenue width (vertical one) and height (horizontal one)
W, H = 2 + QW + AW + QW + 2, 1 + QH + AH + QH + 1   # 112 x 80
VX0, HY0 = 2 + QW, 1 + QH    # first column of the vertical avenue, first row of the horizontal one
CAR_LEN = 11                 # train carriage length in tiles, doors included
TRAIN_CARS = [22, 35, W - 22 - CAR_LEN, W - 35 - CAR_LEN]   # first column of each carriage

# ---------------------------------------------------------------- districts
def district(theme):
    """The original 50 x 36 layout's interior, without radios, cages, spawns or hatch spots."""
    g = [['.'] * 50 for _ in range(36)]
    def s(x, y, c): g[y][x] = c
    def h(x, y, n, c='#'):
        for i in range(n): g[y][x + i] = c
    def v(x, y, n, c='#'):
        for i in range(n): g[y + i][x] = c
    def blk(x, y, w, hh, c):
        for j in range(hh):
            for i in range(w): g[y + j][x + i] = c
    if theme == 'carnival':
        for x in range(2, 48): s(x, 17, ','); s(x, 18, ',')
        for y in range(1, 35): s(24, y, ','); s(25, y, ',')
        blk(23, 16, 4, 4, 'O')
        for (x, y) in [(6, 4), (38, 26), (15, 27), (33, 4)]: blk(x, y, 3, 3, 'K')
        h(4, 10, 12); s(7, 10, 'W'); s(12, 10, 'P'); s(10, 10, '.')
        v(15, 10, 5); s(15, 12, 'W')
        h(34, 22, 12); s(37, 22, 'P'); s(42, 22, 'W'); s(39, 22, '.')
        v(34, 22, 5); s(34, 24, 'W')
        h(40, 10, 7); h(40, 15, 7); v(40, 10, 6); v(46, 10, 6)
        s(43, 10, 'W'); s(40, 13, 'P'); s(46, 12, '.'); s(43, 15, '.')
        h(4, 22, 8); h(4, 30, 8); v(4, 22, 9); v(11, 22, 9)
        s(7, 22, 'P'); s(11, 26, 'W'); s(4, 27, 'W'); s(8, 30, '.')
        v(19, 4, 6); h(19, 4, 4); s(19, 7, 'P')
        h(28, 11, 6); v(33, 11, 4); s(30, 11, 'P')
        v(30, 24, 6); h(26, 29, 5); s(30, 26, 'P'); s(28, 29, 'W')
        h(16, 22, 5); v(20, 22, 3); s(18, 22, 'P')
        v(10, 14, 3); h(6, 14, 5); s(8, 14, 'P')
        for (x, y) in [(5, 3), (44, 3), (22, 9), (28, 9), (22, 24), (28, 24), (13, 33), (36, 33), (3, 16), (46, 19), (17, 13), (32, 20)]: s(x, y, 'T')
        for (x, y) in [(12, 4), (13, 4), (36, 16), (37, 16), (37, 17), (20, 31), (21, 31), (44, 31), (45, 31), (2, 6), (2, 7)]: s(x, y, 'b')
    else:
        for y in (13, 21, 29):
            for x in range(2, 48): s(x, y, '=')
        def car(x, y, n, win=None):
            h(x, y, n)
            if win is not None: s(x + win, y, 'W')
        car(4, 13, 7, 3); s(11, 13, 'P'); car(12, 13, 7, 4); s(19, 13, '.'); car(20, 13, 6)
        car(30, 13, 7, 2); s(37, 13, 'P'); car(38, 13, 8, 5)
        car(6, 29, 8, 4); s(14, 29, 'P'); car(15, 29, 6); s(21, 29, '.'); car(22, 29, 7, 3); s(29, 29, 'P'); car(30, 29, 8)
        car(14, 21, 6, 2); s(20, 21, 'P'); car(21, 21, 6, 3)
        car(33, 21, 5); s(38, 21, 'P'); car(39, 21, 5, 2)
        h(18, 2, 14); h(18, 8, 14); v(18, 2, 7); v(31, 2, 7)
        s(22, 2, 'W'); s(27, 8, 'W'); s(18, 5, 'P'); s(31, 6, 'W'); s(24, 8, '.'); s(30, 2, '.')
        blk(4, 2, 2, 2, 'O')
        blk(44, 16, 2, 2, 'O')
        for (x, y, w, hh) in [(8, 17, 2, 2), (27, 17, 3, 1), (40, 8, 2, 2), (12, 24, 2, 2), (36, 32, 2, 1), (44, 24, 2, 2)]: blk(x, y, w, hh, 'K')
        for (x, y) in [(2, 15), (47, 11), (15, 9), (35, 10), (3, 25), (26, 25), (46, 33), (10, 33), (33, 17), (19, 17)]: s(x, y, 'T')
        for (x, y) in [(9, 10), (10, 10), (39, 17), (40, 17), (23, 25), (24, 25), (42, 33), (16, 33), (17, 33)]: s(x, y, 'b')
    return [row[2:48] for row in g[1:35]]   # interior only

# Original radio / cage / hatch / spawn spots (district coordinates of the 50 x 36 layout).
SPOTS = {
    'carnival': dict(R=[(43, 12), (7, 26), (28, 6), (3, 19), (43, 27), (9, 7), (36, 13)],
                     C=[(12, 19), (37, 19), (25, 7), (26, 31)], X=[(16, 8), (33, 30), (41, 18)]),
    'train': dict(R=[(25, 4), (7, 7), (43, 4), (4, 18), (41, 25), (19, 32), (33, 32)],
                  C=[(21, 6), (13, 17), (36, 25), (6, 26)], X=[(13, 4), (36, 7), (26, 33)]),
}

def place(g, quad, mx, my):
    """Copy a district into quadrant (qx, qy) of the big grid, mirrored as asked."""
    qx, qy = quad
    ox, oy = (2 if qx == 0 else VX0 + AW), (1 if qy == 0 else HY0 + AH)
    for y in range(QH):
        for x in range(QW):
            sx = QW - 1 - x if mx else x
            sy = QH - 1 - y if my else y
            g[oy + y][ox + x] = DIST[sy][sx]

def to_big(quad, mx, my, x, y):
    """District coordinates (50 x 36 layout) to big-map coordinates."""
    qx, qy = quad
    ox, oy = (2 if qx == 0 else VX0 + AW), (1 if qy == 0 else HY0 + AH)
    ix, iy = x - 2, y - 1
    if mx: ix = QW - 1 - ix
    if my: iy = QH - 1 - iy
    return ox + ix, oy + iy

FREE = set('.,')
def is_free(g, x, y, rails_ok=False):
    return 0 <= x < W and 0 <= y < H and (g[y][x] in FREE or (rails_ok and g[y][x] == '='))

def find_free(g, px, py, w=1, h=1, margin=1, rails_ok=False):
    """Nearest top-left corner to (px, py) where a w x h block plus a free margin fits."""
    best = None
    for r in range(0, 30):
        for y in range(py - r, py + r + 1):
            for x in range(px - r, px + r + 1):
                if max(abs(x - px), abs(y - py)) != r: continue
                ok = all(is_free(g, xx, yy, rails_ok) for yy in range(y - margin, y + h + margin) for xx in range(x - margin, x + w + margin))
                if ok: return x, y
    raise SystemExit(f'no room for {w}x{h} near {px},{py}')

def blk(g, x, y, w, h, c):
    for j in range(h):
        for i in range(w): g[y + j][x + i] = c

def wallish(c): return c in '# TGKO'
def fix_passages(g):
    """Windows and pallets must sit in a 1-tile gap of a straight wall; drop any that don't."""
    changed = True
    while changed:
        changed = False
        for y in range(H):
            for x in range(W):
                if g[y][x] in 'WP':
                    at = lambda xx, yy: g[yy][xx] if 0 <= xx < W and 0 <= yy < H else ' '
                    lr = wallish(at(x - 1, y)) and wallish(at(x + 1, y))
                    ud = wallish(at(x, y - 1)) and wallish(at(x, y + 1))
                    if lr == ud: g[y][x] = '.'; changed = True

def near_train(x, y):
    """Within 3 tiles of a train carriage (cages there would wall up its windows)."""
    return HY0 + 3 - 3 <= y <= HY0 + 6 + 3 and any(x0 - 3 <= x <= x0 + CAR_LEN + 2 for x0 in TRAIN_CARS)

QUADS = [((0, 0), False, False), ((1, 0), True, False), ((0, 1), False, True), ((1, 1), True, True)]

def build(theme):
    global DIST
    DIST = district(theme)
    g = [[' '] * W for _ in range(H)]
    for y in range(1, H - 1):
        for x in range(2, W - 2): g[y][x] = '.'
    for x in range(1, W - 1): g[0][x] = '#'; g[H - 1][x] = '#'
    for y in range(H): g[y][1] = '#'; g[y][W - 2] = '#'
    for q, mx, my in QUADS: place(g, q, mx, my)
    sp = SPOTS[theme]
    # Avenues: a lamp-lit midway with booths (carnival) or rails carried across (train).
    cx, cy = VX0 + AW // 2, HY0 + AH // 2      # centre of the cross
    in_h = lambda y: HY0 <= y < HY0 + AH
    in_v = lambda x: VX0 <= x < VX0 + AW
    if theme == 'carnival':
        for y in range(1, H - 1):
            for x in (cx - 1, cx): g[y][x] = ','
        for x in range(2, W - 2):
            for y in (cy - 1, cy): g[y][x] = ','
        for y in range(4, H - 4, 8):
            if HY0 - 2 <= y < HY0 + AH + 2: continue
            g[y][VX0 + 2] = 'T'; g[y + 4][VX0 + AW - 3] = 'T'
        for x in range(8, W - 8, 10):
            if VX0 - 2 <= x < VX0 + AW + 2: continue
            g[HY0 + 1][x] = 'T' if (x // 10) % 2 else 'b'; g[HY0 + AH - 2][x + 5] = 'b'
        # Game booths with pallets along the midway.
        for y in (6, 16, 24, H - 8, H - 18, H - 26):
            for x0 in (VX0 + 1, VX0 + AW - 6):
                for i in range(5): g[y][x0 + i] = '#'
                g[y][x0 + 2] = 'P'
        for x in (12, 26, W - 13, W - 27):
            for y0 in (HY0 + 1, HY0 + AH - 4):
                for i in range(3): g[y0 + i][x] = '#'
                g[y0 + 1][x] = 'W' if x < 20 or x > W - 20 else 'P'
    else:
        for y in range(1, H - 1):
            if g[y][VX0 - 1] == '=' and g[y][VX0 + AW] == '=':
                for x in range(VX0, VX0 + AW): g[y][x] = '='
        for y in range(5, H - 5, 9):
            if HY0 - 2 <= y < HY0 + AH + 2 or g[y][VX0 + 1] == '=': continue
            g[y][VX0 + 1] = 'T'; g[y][VX0 + AW - 2] = 'b'
        for x in range(9, W - 9, 12):
            if VX0 - 2 <= x < VX0 + AW + 2: continue
            g[HY0 + 1][x] = 'b'; g[HY0 + AH - 2][x + 6] = 'T'
        # Crate stacks and a few fences with gaps in the avenues.
        for (x, y) in [(VX0 + 4, 8), (VX0 + AW - 6, 25), (VX0 + 4, H - 10), (VX0 + AW - 6, H - 27), (18, HY0 + 3), (W - 20, HY0 + 5)]:
            if all(g[yy][xx] == '.' for yy in range(y - 1, y + 3) for xx in range(x - 1, x + 3)): blk(g, x, y, 2, 2, 'K')
        # An abandoned passenger train parked along the horizontal avenue: four carriages, two on
        # each side of the crossing. Each carriage is a wall box with a double door (D) at both
        # ends and two windows on each side; the floor inside is 2 tiles wide. Rails run under it.
        ty0 = HY0 + 3
        for y in (ty0 + 1, ty0 + 2):
            for x in list(range(2, VX0)) + list(range(VX0 + AW, W - 2)):
                if g[y][x] == '.': g[y][x] = '='
        for x0 in TRAIN_CARS:
            for x in range(x0, x0 + CAR_LEN):
                g[ty0][x] = '#'; g[ty0 + 3][x] = '#'
                g[ty0 + 1][x] = '.'; g[ty0 + 2][x] = '.'
            for y in (ty0 + 1, ty0 + 2): g[y][x0] = 'D'; g[y][x0 + CAR_LEN - 1] = 'D'
            for dx in (2, CAR_LEN - 3): g[ty0][x0 + dx] = 'W'; g[ty0 + 3][x0 + dx] = 'W'
        # A radio inside the second carriage, against the top wall in the middle.
        g[ty0 + 1][TRAIN_CARS[1] + CAR_LEN // 2] = 'R'
    # One landmark per district.
    if theme == 'carnival':
        # The carousel sits in the middle of every district (tiles 23..26, 16..19). Keep it in one,
        # swap the others for a ferris wheel, a big top and a haunted house.
        for (q, mx, my), mark in zip(QUADS, [None, ('O', 6, 2), ('K', 6, 6), ('K', 5, 4)]):
            if not mark: continue
            x0, y0 = to_big(q, mx, my, 23, 16)
            x1, y1 = to_big(q, mx, my, 26, 19)
            xa, ya = min(x0, x1), min(y0, y1)
            blk(g, xa, ya, 4, 4, ',')
            c, w, h = mark
            x, y = find_free(g, xa + 2 - w // 2, ya + 2 - h // 2, w, h)
            blk(g, x, y, w, h, c)
    else:
        # Locomotives at the head of a train in the top-right and bottom-right districts,
        # an engine shed bottom-left and a signal tower bottom-right.
        for q, mx, my in (QUADS[1], QUADS[3]):
            bx, by = to_big(q, mx, my, 38, 13)   # first tile of the 8-long car on the rails row
            xs = sorted([bx, to_big(q, mx, my, 45, 13)[0]])
            for x in range(xs[0], xs[1] + 1): g[by][x] = 'K'
        x, y = find_free(g, *to_big(*QUADS[2], 38, 6), 5, 4)
        blk(g, x, y, 5, 4, 'K')
        x, y = find_free(g, *to_big(*QUADS[3], 10, 7), 3, 3)
        blk(g, x, y, 3, 3, 'O')
    # Radios: 11 (6 are needed with 4 survivors), spread over the districts.
    picks = [[0, 2, 4], [1, 3, 6], [0, 5, 3], [2, 6]]
    for (q, mx, my), idx in zip(QUADS, picks):
        for i in idx:
            x, y = find_free(g, *to_big(q, mx, my, *sp['R'][i]))
            g[y][x] = 'R'
        for c in sp['X'][:2] if q[1] == 0 else sp['X'][1:]:
            x, y = find_free(g, *to_big(q, mx, my, *c), margin=0)
            g[y][x] = 'X'
        # Two survivor starts per district: its outer corner and its middle.
        for c in [(3, 1), (12, 18)]:
            x, y = find_free(g, *to_big(q, mx, my, *c), margin=0)
            g[y][x] = 'S'
    # Hunter starts in the middle.
    x, y = find_free(g, cx, cy, margin=0)
    g[y][x] = 'H'
    # Roller coaster stations (carnival): one at each end of the cross, joined by an elevated loop.
    if theme == 'carnival':
        for (px, py) in [(cx + 4, 4), (W - 7, cy + 3), (cx - 5, H - 5), (6, cy - 4)]:
            x, y = find_free(g, px, py, margin=1)
            g[y][x] = 'Y'
    # Cages: 8, each as far as possible from the others, the spawns and the gates.
    avoid = [(x, y) for y in range(H) for x in range(W) if g[y][x] in 'SHY']
    avoid += [(2, 26), (W - 3, H - 9)] if theme == 'carnival' else [(2, 8), (W - 3, H - 11)]
    cand = [(x, y) for y in range(3, H - 3) for x in range(4, W - 4)
            if all(g[yy][xx] in '.,' for yy in range(y - 1, y + 2) for xx in range(x - 1, x + 2))
            and not (theme == 'train' and near_train(x, y))]
    cages = []
    start = min(cand, key=lambda c: (c[0] - 20) ** 2 + (c[1] - 18) ** 2)
    cages.append(start)
    while len(cages) < 8:
        def score(c):
            d1 = min((c[0] - a) ** 2 + (c[1] - b) ** 2 for a, b in cages)
            d2 = min((c[0] - a) ** 2 + (c[1] - b) ** 2 for a, b in avoid)
            return min(d1, 4 * d2)
        cages.append(max(cand, key=score))
    for x, y in cages: g[y][x] = 'C'
    # Gates: one top-left, one bottom-right, far apart.
    gates = [('L', (26, 27)), ('R', (H - 9, H - 8))] if theme == 'carnival' else [('L', (8, 9)), ('R', (H - 11, H - 10))]
    for side, ys in gates:
        for y in ys:
            if side == 'L':
                g[y][1] = 'G'; g[y][0] = 'E'
                g[y][2] = '.'
            else:
                g[y][W - 2] = 'G'; g[y][W - 1] = 'E'
                g[y][W - 3] = '.'
    # Windows and pallets right next to something you hold E at (radio, cage, gate lever, coaster
    # station) would take the key press, so those become plain wall.
    for y in range(H):
        for x in range(W):
            if g[y][x] in 'RCY' or (g[y][x] == '.' and (g[y][x - 1] == 'G' or (x + 1 < W and g[y][x + 1] == 'G'))):
                for yy in range(y - 2, y + 3):
                    for xx in range(x - 2, x + 3):
                        if 0 <= yy < H and 0 <= xx < W and g[yy][xx] in 'WP': g[yy][xx] = '#'
    fix_passages(g)
    return [''.join(r) for r in g]

HEAD = {
    'carnival': ('carnival', 'Abandoned Carnival', 'carnival',
                 '// Abandoned carnival at night: four districts (carousel, ferris wheel, big top, haunted house)\n'
                 '// around a lamp-lit midway. Generated by tools/make-maps.py; edit that and re-run.'),
    'train': ('trainYard', 'Snowy Train Yard', 'train',
              '// Snowy train yard: rows of parked trains, a station, locomotives, an engine shed and a signal tower.\n'
              '// Generated by tools/make-maps.py; edit that and re-run.'),
}
IDS = {'carnival': 'carnival', 'train': 'train-yard'}
here = os.path.dirname(os.path.abspath(__file__))
for theme in ('carnival', 'train'):
    var, name, th, comment = HEAD[theme]
    rows = build(theme)
    body = '\n'.join(f"    '{r}'," for r in rows)
    out = f"{comment}\n// Legend is in src/map.ts. Every row must be the same width.\nimport {{ MapSource }} from '../map';\n\nexport const {var}: MapSource = {{\n  id: '{IDS[theme]}',\n  name: '{name}',\n  theme: '{th}',\n  rows: [\n{body}\n  ],\n}};\n"
    open(os.path.join(here, '..', 'src', 'maps', f'{var}.ts'), 'w').write(out)
    print(theme, len(rows[0]), 'x', len(rows), {c: sum(r.count(c) for r in rows) for c in 'RCXSHGWPD'})
