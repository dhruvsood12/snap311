"""Layout arithmetic at large text, from the style numbers in mobile/src.

Text widths are measured with macOS's SF font at the right weight, so they are
close to iOS and approximate for Android's Roboto. Heights come from the code.
"""
from functools import lru_cache

from PIL import ImageFont

SF = '/System/Library/Fonts/SFNS.ttf'
AXES = [a['name'] for a in ImageFont.truetype(SF, 20).get_variation_axes()]


@lru_cache(None)
def font(size, weight):
    f = ImageFont.truetype(SF, round(size * 4))
    values = []
    for axis in ImageFont.truetype(SF, 20).get_variation_axes():
        name = axis['name'].decode() if isinstance(axis['name'], bytes) else axis['name']
        if 'eight' in name:
            values.append(weight)
        elif 'ptical' in name:
            values.append(min(axis['maximum'], max(axis['minimum'], size)))
        else:
            values.append(axis['default'])
    f.set_variation_by_axes(values)
    return f


def width(text, size, weight=400):
    return font(size, weight).getlength(text) / 4


def lines(text, size, room, weight=400):
    count, line = 1, ''
    for word in text.split(' '):
        trial = f'{line} {word}'.strip()
        if width(trial, size, weight) <= room or not line:
            line = trial
        else:
            count += 1
            line = word
    return count


def tab_bar(scale, inset):
    icon = round(24 * scale)
    tab = max(54, 12 + icon + 2 + 13 * scale)
    return 6 + tab + 8 + 8 + inset


HAIR = 0.33


def summary_head(scale, inner):
    heading, toggle = 22 * scale, 48
    face = 20 + 2 + round(15 * scale) + 6 + width('List', 13 * scale, 600)
    fits = width('San Francisco', 17 * scale, 600) + 8 + max(48, face) <= inner
    content = max(heading, toggle) if fits else heading + toggle
    return 20 + 2 * HAIR + content - 16


def card(name, screen_w, screen_h, top, side, bottom, scale, title, group, count='3 reports within 160 m', when='first 3 d ago'):
    usable = screen_w - 2 * side
    scene = screen_h - tab_bar(scale, bottom)
    head = summary_head(scale, usable - 48 - 2 * HAIR)
    below = top + 4 + head + 8
    full = head + 10 + (18 * scale + 48 if scale >= 1.3 else 48)
    above = scene * 0.4
    compact = top + 4 + full + 8 > above
    cover = compact or above - below < 72
    room = scene - below if cover else scene * 0.6
    inner = usable - 32 - 2 * HAIR
    close = max(48, 16 + width('Close', 13 * scale, 600))
    labels = inner - 8 - close
    one = width(count, 13 * scale, 600) + 8 + width(when, 13 * scale, 600) <= labels
    label_h = 18 * scale if one else 18 * scale * (lines(count, 13 * scale, labels, 600) + 1)
    row = max(48, label_h)
    mark = round(18 * scale)
    title_h = 28 * scale * lines(title, 22 * scale, inner - mark - 10, 700)
    group_h = 18 * scale * lines(group, 13 * scale, inner)
    header = 4 + 6 + row + 6 + title_h + 6 + group_h
    body = room - HAIR - 6 - header - 10 - 14
    button = max(48, 16 + 20 * scale)
    print(f'{name:34} text {scale:>4}x  screen above tabs {scene:6.1f}  card {room:6.1f}  fixed header {header:6.1f}  scrolling body {body:6.1f}  (one button is {button:.0f} or more)')


print('PLACE CARD, landscape. Title "SF Public Works", group "Streets and sidewalks"')
for phone in (('iPhone SE 3', 667, 375, 0, 0, 0), ('iPhone 14', 844, 390, 0, 47, 21), ('iPhone 15 Pro', 852, 393, 0, 59, 21), ('iPhone 17 Pro', 874, 402, 0, 62, 20), ('iPhone 15 Pro Max', 932, 430, 0, 59, 21), ('Android 412x915, gesture bar', 915, 412, 24, 0, 24)):
    for scale in (1.0, 1.3, 1.5, 1.75, 2.0):
        card(*phone, scale, 'SF Public Works', 'Streets and sidewalks')
    print()

print('PLACE CARD, portrait, 2x')
for phone in (('iPhone SE 3', 375, 667, 20, 0, 0), ('iPhone 14', 390, 844, 47, 0, 34), ('Android 360x640, 3-button bar', 360, 640, 24, 0, 48), ('Android 360x800, gesture bar', 360, 800, 24, 0, 24)):
    for title, group in (('SF Public Works', 'Streets and sidewalks'), ('Pothole or street pavement damage', 'Streets and sidewalks'), ('Missing or damaged sewer vent cover', 'Streets and sidewalks')):
        card(*phone, 2.0, title, group)

print('\n911 CARD, portrait: how far below the top of the visible area the Call 911 button starts, after the auto-scroll')
SAMPLES = {
    '1 sentence, 74 characters': 'A power line is down across the sidewalk and the street at 400 Van Ness Av.',
    '2 sentences, 152 characters': 'A power line is down across the sidewalk and the street at 400 Van Ness Ave. People are walking around it and a parked car is touching the wire right now.',
    '3 sentences, 228 characters': 'A power line is down across the sidewalk and the street at 400 Van Ness Ave. People are walking around it and a parked car is touching the wire right now. The wire is close to a bus stop, and there is water in the gutter next to it.',
}
for phone, w, h, top, bottom in (('iPhone SE 3', 375, 667, 20, 0), ('iPhone 14', 390, 844, 47, 34), ('iPhone 17 Pro', 402, 874, 62, 34)):
    for scale in (1.0, 1.3, 2.0):
        stacked = scale >= 1.3
        bar = max(52, 12 + 22 * scale + 2 + 18 * scale) if stacked else 52
        view = h - top - bottom - bar
        inner = w - 32 - 2 - 28
        for label, body in SAMPLES.items():
            start = 20 + 1 + 14 + 18 * scale + 8 + 28 * scale * lines('This looks dangerous. Call 911.', 22 * scale, inner, 700) + 8 + 20 * scale * lines(body, 15 * scale, inner) + 8
            size = 56 if scale < 2 else max(56, 16 + 22 * scale)
            state = 'whole button visible' if start + size <= view else ('cut off' if start < view else 'below the screen')
            print(f'{phone:14} {scale}x  {label:28} button at {start:5.0f} to {start + size:5.0f} of {view:4.0f} visible: {state}')

print('\nLANGUAGE CHIPS below 1.3x, three a row. Room for the word in a chip, and the word')
for w in (360, 375, 390, 402):
    box = w - 32 - 2 * HAIR - 32
    chip = (box - 12) / 3
    for scale in (1.0, 1.15, 1.29):
        plain = chip - 2 - 16 - 32
        ticked = plain - 8 - round(15 * scale)
        parts = []
        for word in ('English', 'Español', '中文', 'Filipino', 'Tiếng', 'Русский'):
            need = width(word, 15 * scale, 600)
            parts.append(f'{word} {need:.0f}' + (' BREAKS when chosen' if need > ticked else '') + (' BREAKS always' if need > plain else ''))
        print(f'{w} pt, {scale}x: room {plain:.0f}, with tick {ticked:.0f}: ' + '; '.join(parts))

print('\nPLACE CARD BUTTONS at 2x, two a row that cannot wrap')
for w in (320, 360, 375, 390):
    room = (w - 32 - 2 * HAIR - 8) / 2 - 2 - 32
    print(f'{w} pt: room {room:.0f}: ' + '; '.join(f'{word} {width(word, 30, 600):.0f}' + (' BREAKS' if width(word, 30, 600) > room else '') for word in ('issue?', 'Report', 'report', 'removed', 'Retry', 'retry')))

print('\nMAP in landscape at 2x: list height, key closed')
for phone, w, h, top, side, bottom in (('iPhone SE 3', 667, 375, 0, 0, 0), ('iPhone 14', 844, 390, 0, 47, 21), ('iPhone 17 Pro', 874, 402, 0, 62, 20), ('Android 412x915', 915, 412, 24, 0, 24)):
    usable = w - 2 * side
    scene = h - tab_bar(2, bottom)
    full = summary_head(2, usable - 48.7) + 10 + 36 + 48
    map_top = top + 4 + full + 8
    stale = 12 + 0.66 + 36 + 2 + 32 * lines('Places shown may be out of date. They update by themselves once Fixline can connect.', 24, usable - 44.7)
    print(f'{phone:16} area above tabs {scene:.0f}, list starts at {map_top:.0f}, height {scene - map_top:.0f}; with the out-of-date banner {scene - map_top - stale - 8:.0f}')

print('\nMAP ERROR SCREEN (EmptyState, does not scroll) at 2x, after Try again while offline')
for phone, w, h, side, bottom in (('iPhone SE 3 landscape', 667, 375, 0, 0), ('iPhone 14 landscape', 844, 390, 47, 21), ('iPhone 17 Pro landscape', 874, 402, 62, 20), ('iPhone SE 3 portrait', 375, 667, 0, 0)):
    room = w - 2 * side - 48
    scene = h - tab_bar(2, bottom)
    content = 40 + 10 + 44 * lines("The live map couldn't load", 34, room, 600) + 10 + 40 * lines('Something went wrong while loading it. Try again in a moment.', 30, room) + 10 + 56 + 10 + 40 * lines("Still can't reach the live map. Fixline tries again by itself once it can connect.", 30, room)
    cut = (content - scene) / 2
    print(f'{phone:24} content {content:.0f} in {scene:.0f}: ' + (f'{cut:.0f} cut off at the top and at the bottom' if cut > 0 else 'fits'))
