"""Contrast of every colour pair Fixline's app code puts on screen, light and dark.

Independent of mobile/scripts/theme.test.mjs. Colours are parsed from
mobile/src/tokens.ts; map tile colours are sampled from committed screenshots.
Usage: python contrast.py <checkout>
"""
import re
import sys
from collections import Counter
from pathlib import Path

from PIL import Image

ROOT = Path(sys.argv[1])
SOURCE = (ROOT / 'mobile/src/tokens.ts').read_text()


def parse(scheme):
    block = re.search(r'\n  ' + scheme + r': \{(.*?)\n  \},', SOURCE, re.S).group(1)
    out = {}
    for name, value in re.findall(r"(\w+): '([^']+)'", block):
        if value.startswith('#'):
            out[name] = tuple(int(value[i:i + 2], 16) for i in (1, 3, 5)) + (1.0,)
        else:
            r, g, b, a = re.match(r'rgba\((\d+),(\d+),(\d+),([\d.]+)\)', value).groups()
            out[name] = (int(r), int(g), int(b), float(a))
    return out


def over(top, under):
    a = top[3]
    return tuple(top[i] * a + under[i] * (1 - a) for i in range(3)) + (1.0,)


def fade(colour, opacity):
    return colour[:3] + (colour[3] * opacity,)


def lum(c):
    def ch(v):
        v /= 255
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2])


def ratio(a, b):
    x, y = sorted((lum(a), lum(b)), reverse=True)
    return (x + 0.05) / (y + 0.05)


def hexed(c):
    return '#%02X%02X%02X' % tuple(round(v) for v in c[:3])


BLACK, WHITE = (0, 0, 0, 1.0), (255, 255, 255, 1.0)


def tiles(path, box):
    """The commonest colours of a map screenshot: land, water, parks, roads."""
    image = Image.open(ROOT / path).convert('RGB').crop(box)
    counts = Counter()
    for r, g, b in image.get_flattened_data():
        counts[(r // 12 * 12 + 6, g // 12 * 12 + 6, b // 12 * 12 + 6)] += 1
    total = sum(counts.values())
    return [(c + (1.0,), n / total) for c, n in counts.most_common(400) if n / total >= 0.004]


rows = []


def check(group, what, where, fg, bg, need, scheme, exempt=''):
    r = ratio(fg, bg)
    status = 'exempt' if exempt else ('pass' if r >= need else 'FAIL')
    rows.append((group, what, where, scheme, hexed(fg), hexed(bg), r, need, status, exempt))


MAPS = {
    'light': [('iOS', 'docs/evidence/ui-refresh/ios-ud2-l-01-map.jpg', (0, 165, 276, 535))],
    'dark': [('iOS', 'docs/evidence/ui-refresh/ios-ud2-d-01-map.jpg', (0, 165, 276, 535))],
}

for scheme in ('light', 'dark'):
    t = parse(scheme)
    bg, grouped, surface, raised, pressed = t['bg'], t['grouped'], t['surface'], t['raised'], t['pressed']
    glass = over(fade(t['glass'], 0.84), bg)
    soft, dsoft = t['accentSoft'], t['dangerSoft']

    def text(what, where, fg, ground, need=4.5, exempt=''):
        check('text', what, where, fg, ground, need, scheme, exempt)

    def ui(what, where, fg, ground, need=3.0, exempt=''):
        check('non-text', what, where, fg, ground, need, scheme, exempt)

    text('Body and headings on the screen', 'Report, Result, Welcome', t['text'], bg)
    text('Body and headings on a card', 'cards, list rows, map summary, place card', t['text'], surface)
    text('Titles on the grouped ground', 'About, Privacy, Terms', t['text'], grouped)
    text('Muted text on the screen', 'notes, hints, routed card', t['textMuted'], bg)
    text('Muted text on a card', 'About rows, place card values, map note', t['textMuted'], surface)
    text('Muted text on the grouped ground', 'section heads and footers of About, Privacy, Terms', t['textMuted'], grouped)
    text('Placeholder in the note', 'index.tsx:545', t['textFaint'], surface)
    text('Placeholder in the address', 'AddressEntry.tsx:187', t['textFaint'], bg)
    text('Pipeline steps that wait or were skipped', 'ResultParts.tsx:449', t['textFaint'], bg)
    text('Link on the screen', 'type.link', t['accentText'], bg)
    text('Link on a card', 'Change, Hide key, English copy, policy links', t['accentText'], surface)
    text('Link on the grouped ground', 'About and policy footers', t['accentText'], grouped)
    text('Link on the danger card (Retry check)', 'ResultParts.tsx:407', t['accentText'], dsoft)
    text('Link while pressed, 60%, on the screen', 'ui.tsx:600', over(fade(t['accentText'], 0.6), bg), bg)
    text('Link while pressed, 60%, on a card', 'ui.tsx:600', over(fade(t['accentText'], 0.6), surface), surface)
    text('Link while pressed, 60%, on the danger card', 'ui.tsx:600', over(fade(t['accentText'], 0.6), dsoft), dsoft)
    text('Why this route while pressed, 60%', 'ResultParts.tsx:515', over(fade(t['text'], 0.6), bg), bg)
    text('Step number', 'about.tsx:197', t['accentText'], surface)
    text('Location warning heading', 'index.tsx:430', t['accentText'], soft)
    text('Location warning body', 'index.tsx:432', t['textMuted'], soft)
    text('Danger heading', 'ResultParts.tsx:405', t['danger'], dsoft)
    text('Danger card title', 'ResultParts.tsx:409', t['text'], dsoft)
    text('Danger card body, muted', 'ResultParts.tsx:410', t['textMuted'], dsoft)
    text('Tick box label', 'ResultParts.tsx:596', t['text'], dsoft)
    text('Failed time, title bar', 'result.tsx:775', t['danger'], bg)
    text('Note count when full', 'index.tsx:635', t['danger'], bg)
    text('Add to map error', 'AddToMap.tsx:180', t['danger'], bg)
    text('Primary button', 'ui.tsx:588', t['onAccent'], t['accent'])
    text('Primary button, pressed', 'ui.tsx:587', t['onAccent'], t['accentPressed'])
    text('Call 911 button', 'ui.tsx:597', t['onDanger'], t['dangerFill'])
    text('Call 911 button, pressed', 'ui.tsx:596', t['onDanger'], t['dangerPressed'])
    text('Secondary button', 'ui.tsx:613', t['text'], raised)
    text('Secondary button, pressed', 'ui.tsx:612', t['text'], pressed)
    text('Selected button or language chip', 'ui.tsx:621', t['text'], soft)
    text('Filing link button', 'ui.tsx:610', t['accentText'], soft)
    text('Filing link button, pressed', 'ui.tsx:612', t['accentText'], pressed)
    for ground_name, ground in (('the screen', bg),):
        text(f'Primary button, disabled at 45%, on {ground_name}', 'ui.tsx:598', over(fade(t['onAccent'], 0.45), over(fade(t['accent'], 0.45), ground)), over(fade(t['accent'], 0.45), ground), exempt='disabled control')
        text(f'Secondary button, disabled at 45%, on {ground_name}', 'ui.tsx:598', over(fade(t['text'], 0.45), over(fade(raised, 0.45), ground)), over(fade(raised, 0.45), ground), exempt='disabled control')
    text('+1 added, disabled at 45%, on the place card', 'ClusterCard.tsx:133', over(fade(t['text'], 0.45), over(fade(soft, 0.45), surface)), over(fade(soft, 0.45), surface), exempt='disabled control')
    text('Report removed, disabled at 45%, on the place card', 'ClusterCard.tsx:133', over(fade(t['text'], 0.45), over(fade(raised, 0.45), surface)), over(fade(raised, 0.45), surface), exempt='disabled control')
    text('Badge: Model pick', 'ui.tsx:631', t['textMuted'], raised)
    text('Badge: Your pick', 'ui.tsx:632', t['accentText'], soft)
    text('Tab, not selected', 'TabBar.tsx:85', t['text'], glass)
    text('Tab, selected', 'TabBar.tsx:86', t['accentText'], raised)
    text('Tab, pressed and selected', 'TabBar.tsx:84', t['accentText'], pressed)
    text('Category option source, not selected', 'ResultParts.tsx:368', t['textMuted'], surface)
    text('Category option source, selected', 'ResultParts.tsx:368', t['textMuted'], soft)
    text('Category option source, pressed', 'ResultParts.tsx:544', t['textMuted'], pressed)
    text('Address result city', 'AddressEntry.tsx:220', t['textMuted'], raised)
    text('Address result city, pressed', 'AddressEntry.tsx:297', t['textMuted'], pressed)
    text('List row line, selected', 'PlaceList.tsx:61', t['textMuted'], soft)
    text('List row line, pressed', 'PlaceList.tsx:61', t['textMuted'], pressed)
    text('Key name', 'map.tsx:925', t['textMuted'], raised)
    text('Key count', 'map.tsx:926', t['text'], raised)
    text('Number on a pin badge', 'map.tsx:867', t['onAccent'], t['accent'])
    text('Report written by Claude (English block)', 'result.tsx:370', t['textMuted'], surface)
    for name, photo in (('white', WHITE), ('black', BLACK)):
        chip = over(t['scrim'], photo)
        text(f'Photo chip, muted text, {name} photo', 'index.tsx:597', t['textMuted'], chip)
        text(f'Photo chip, tag, {name} photo', 'index.tsx:596', t['text'], chip)
        text(f'Retake, {name} photo', 'index.tsx:598', t['text'], chip)
        ui(f'Retake border against its fill, {name} photo', 'index.tsx:598', t['borderStrong'], chip, exempt='text names the button')
        ui(f'Retake border against the photo, {name} photo', 'index.tsx:598', t['borderStrong'], photo, exempt='text names the button')
    text('Photo address chip on Result (opaque)', 'ResultParts.tsx:482', t['text'], surface)

    ui('Note border against its fill', 'index.tsx:642', t['borderStrong'], surface)
    ui('Note border against the screen', 'index.tsx:642', t['borderStrong'], bg)
    ui('Address border', 'AddressEntry.tsx:278', t['borderStrong'], bg)
    ui('Focused field border against the screen', 'index.tsx:647', t['accentBorder'], bg)
    ui('Focused border against the unfocused border', 'index.tsx:647', t['accentBorder'], t['borderStrong'], exempt='caret and keyboard also show focus')
    ui('Secondary button border on the screen', 'ui.tsx:606', t['borderStrong'], bg)
    ui('Secondary button border against its fill', 'ui.tsx:606', t['borderStrong'], raised)
    ui('Secondary button border on a card', 'ui.tsx:606', t['borderStrong'], surface)
    ui('Selected or filing button border on the screen', 'ui.tsx:609', t['accentBorder'], bg)
    ui('Selected or filing button border against its fill', 'ui.tsx:609', t['accentBorder'], soft)
    ui('Tick on a selected button', 'ui.tsx:276', t['accentText'], soft)
    ui('Primary button fill on the screen', 'ui.tsx:585', t['accent'], bg)
    ui('Call 911 fill on the danger card', 'ui.tsx:594', t['dangerFill'], dsoft)
    ui('Danger card border on the screen', 'ResultParts.tsx:561', t['danger'], bg)
    ui('Alert icon', 'ResultParts.tsx:404', t['danger'], dsoft)
    ui('Radio ring, not chosen', 'ResultParts.tsx:550', t['borderStrong'], surface)
    ui('Radio ring, not chosen, pressed', 'ResultParts.tsx:544', t['borderStrong'], pressed)
    ui('Radio ring and dot, chosen', 'ResultParts.tsx:554', t['accentBorder'], soft)
    ui('Tick box, empty', 'ResultParts.tsx:591', t['borderStrong'], dsoft)
    ui('Tick box, ticked, border', 'ResultParts.tsx:595', t['accentBorder'], dsoft)
    ui('Tick in the box', 'ResultParts.tsx:427', t['onAccent'], t['accent'])
    ui('Confidence bar fill against its track', 'ResultParts.tsx:486', t['textMuted'], raised)
    ui('Confidence bar track against the screen', 'ResultParts.tsx:485', raised, bg, exempt='the number is beside it')
    ui('Confidence floor tick', 'ResultParts.tsx:487', t['text'], bg)
    ui('Chevron on the screen', 'ResultParts.tsx:305', t['textFaint'], bg)
    ui('Chevron on a list row', 'PlaceList.tsx:64', t['textFaint'], bg)
    ui('Row icons (pin, language)', 'index.tsx:404', t['textMuted'], surface)
    ui('Back arrow', 'ui.tsx:509', t['accentText'], raised)
    ui('Empty state icon', 'EmptyState.tsx:19', t['textFaint'], bg)
    ui('Welcome progress, done', 'welcome.tsx:102', t['accentBorder'], bg)
    ui('Welcome progress, to come', 'welcome.tsx:101', t['border'], bg, exempt='1 of 3 is beside it')
    ui('Welcome progress, done against to come', 'welcome.tsx:102', t['accentBorder'], t['border'], exempt='1 of 3 is beside it')
    ui('Card grabber', 'ClusterCard.tsx:343', t['borderStrong'], surface)
    ui('Map or List button border', 'map.tsx:896', t['borderStrong'], surface)
    ui('Selected list row bar', 'PlaceList.tsx:88', t['accentBorder'], soft)
    ui('Selected list row tick', 'PlaceList.tsx:64', t['accentText'], soft)
    ui('Selected tab pill against the bar', 'TabBar.tsx:83', raised, glass, exempt='icon shape and ink also change')
    for tone in ('groupStreets', 'groupTraffic', 'groupWater', 'groupCleanliness', 'groupOther'):
        ui(f'{tone}: symbol on its dot', 'PinDot.tsx:14', t['onGroup'], t[tone])
        ui(f'{tone}: dot against its rim', 'PinDot.tsx:22', t[tone], bg)
        ui(f'{tone}: dot on a key chip or card', 'PinDot.tsx:12', t[tone], raised)

    for system, path, box in MAPS[scheme]:
        found = tiles(path, box)
        for label, ink in [('Selected pin ring', t['text']), ('Count badge fill', t['accent']), ('Area ring border', t['textMuted'])]:
            worst = min(found, key=lambda item: ratio(ink, item[0]))
            ui(f'{label} on {system} tiles, worst of {len(found)}', 'map.tsx:220, 852, 861', ink, worst[0])
        for tone in ('groupStreets', 'groupTraffic', 'groupWater', 'groupCleanliness', 'groupOther'):
            worst = min(found, key=lambda item: ratio(t[tone], item[0]))
            ui(f'{tone}: dot straight against {system} tiles, worst', 'PinDot.tsx:12', t[tone], worst[0], exempt=f'a 2 pt rim sits between them, {ratio(t[tone], bg):.2f} against the dot')
        worst = min(found, key=lambda item: ratio(t['text'], over(t['scrim'], item[0])))
        text(f'Area count on {system} tiles, worst', 'map.tsx:857', t['text'], over(t['scrim'], worst[0]))
    if scheme == 'dark':
        for name, tile in (('land', bg), ('road', (0x34, 0x30, 0x2A, 1.0)), ('local road', (0x26, 0x24, 0x1F, 1.0)), ('water', (0x0F, 0x0E, 0x0D, 1.0))):
            ui(f'Area ring border on Android dark {name}', 'map.tsx:76', t['textMuted'], tile)
            ui(f'Darkest pin colour on Android dark {name}', 'map.tsx:76', min((t[g] for g in ('groupStreets', 'groupTraffic', 'groupWater', 'groupCleanliness', 'groupOther')), key=lum), tile)
        text('Android dark map labels on land', 'map.tsx:78', t['textFaint'], bg)
        text('Android dark map labels on a road', 'map.tsx:78', t['textFaint'], (0x34, 0x30, 0x2A, 1.0))

fails = [r for r in rows if r[8] == 'FAIL']
print(f'{len(rows)} pairs, {len(fails)} below the line, {sum(r[8] == "exempt" for r in rows)} exempt\n')
for title, chosen in (('BELOW THE LINE', fails), ('ALL PAIRS', rows)):
    print(f'== {title} ==')
    print('kind | scheme | pair | where | ink | ground | ratio | needs | result')
    for g, what, where, scheme, fg, ground, r, need, status, exempt in chosen:
        print(f'{g} | {scheme} | {what} | {where} | {fg} | {ground} | {r:.2f} | {need} | {status}{" (" + exempt + ")" if exempt else ""}')
    print()
