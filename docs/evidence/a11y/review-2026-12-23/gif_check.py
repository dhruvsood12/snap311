"""Length, looping and flashing of the README's demo GIF."""
import sys

from PIL import Image

im = Image.open(sys.argv[1])
n = im.n_frames
total, lums = 0, []


def lum(rgb):
    def ch(v):
        v /= 255
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return 0.2126 * ch(rgb[0]) + 0.7152 * ch(rgb[1]) + 0.0722 * ch(rgb[2])


CELLS = (6, 13)
for i in range(n):
    im.seek(i)
    small = im.convert('RGB').resize(CELLS, Image.BOX)
    lums.append((total, [lum(small.getpixel((x, y))) for y in range(CELLS[1]) for x in range(CELLS[0])]))
    total += im.info.get('duration', 0)
print(f'size {im.size}, frames {n}, {total / 1000:.1f} s, loop value {im.info.get("loop", "not set")} (0 means for ever)')
worst = 0
for cell in range(CELLS[0] * CELLS[1]):
    turns, last, direction = [], lums[0][1][cell], 0
    for t, values in lums[1:]:
        change = values[cell] - last
        if abs(change) >= 0.1 and min(values[cell], last) < 0.8:
            sign = 1 if change > 0 else -1
            if sign != direction:
                turns.append(t)
                direction = sign
            last = values[cell]
        elif (change > 0) == (direction > 0):
            last = values[cell]
    for i, t in enumerate(turns):
        worst = max(worst, sum(1 for u in turns[i:] if u < t + 1000))
print(f'most light/dark reversals in any 1/78th of the picture within one second: {worst} (three flashes would be 6 reversals)')
