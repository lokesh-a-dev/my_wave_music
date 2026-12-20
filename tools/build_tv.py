#!/usr/bin/env python3
"""Builds the Live TV data the app loads:

  data/tv.json   English-only channels that a browser can play (from the public iptv-org API)
  data/epg.json  TV guide: what's on now and next for the next ~10 hours, with show pictures

Runs on GitHub Actions every few hours (.github/workflows/tv-data.yml) and can be run by hand:
    python3 tools/build_tv.py

Only free, public sources are used:
  - https://iptv-org.github.io/api/  (channels, feeds, streams, logos, blocklist)
  - guide data in the standard XMLTV format from epg.kanya.io (iptv-org channel ids) and i.mjh.nz (Pluto TV)
"""
import gzip, io, json, os, re, sys, time, urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

API = 'https://iptv-org.github.io/api/'
GUIDES = [  # (url, how its channel ids map to ours)
    ('https://epg.kanya.io/us/guide.xml.gz', 'iptv'),
    ('https://i.mjh.nz/PlutoTV/all.xml.gz', 'plu'),
]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')
HOURS_AHEAD, MAX_PROGS = 10, 10
ADULT = re.compile(r'playboy|hustler|penthouse|brazzers|erotic|adult|xxx|vivid|dorcel|redlight|private tv|venus|sexy|18\+|nsfw|porn|nude', re.I)
CAT = {  # iptv-org category → our category
    'news': 'news', 'entertainment': 'entertainment', 'family': 'entertainment', 'movies': 'movies', 'series': 'shows', 'kids': 'kids',
    'animation': 'kids', 'sports': 'sports', 'business': 'business', 'music': 'music', 'documentary': 'docs', 'science': 'docs',
    'education': 'docs', 'culture': 'docs', 'comedy': 'comedy', 'lifestyle': 'lifestyle', 'cooking': 'lifestyle', 'auto': 'lifestyle',
    'travel': 'travel', 'outdoor': 'travel', 'relax': 'travel', 'classic': 'classic', 'weather': 'weather', 'general': 'general',
    'religious': 'religious', 'shop': 'shop', 'legislative': 'gov', 'public': 'general', 'interactive': 'general',
}


def get(url, timeout=120):
    req = urllib.request.Request(url, headers={'User-Agent': 'wave-tv-builder/1.0'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        data = r.read()
    if url.endswith('.gz') or data[:2] == b'\x1f\x8b':
        data = gzip.decompress(data)
    return data


def api(name):
    return json.loads(get(API + name + '.json'))


def build_channels():
    channels = {c['id']: c for c in api('channels')}
    feeds = {(f['channel'], f['id']): f for f in api('feeds')}
    main_feed = {f['channel']: f for f in feeds.values() if f.get('is_main')}
    blocked = {b['channel'] for b in api('blocklist')}
    logos = {}
    for lg in api('logos'):
        u = lg.get('url') or ''
        if not u.startswith('https://') or not lg.get('in_use', True):
            continue
        k = (lg['channel'], lg.get('feed'))
        score = (lg.get('feed') is None) * 2 + (lg.get('format') in ('PNG', 'SVG')) + min((lg.get('width') or 0), 512) / 1024
        if k not in logos or score > logos[k][0]:
            logos[k] = (score, u)

    out = {}
    for s in api('streams'):
        cid, url = s.get('channel'), s.get('url') or ''
        if not cid or cid not in channels or cid in blocked:
            continue
        ch = channels[cid]
        if ch.get('is_nsfw') or ch.get('closed') or ADULT.search(ch.get('name') or ''):
            continue
        if not url.startswith('https://') or s.get('user_agent') or s.get('referrer'):
            continue   # browsers can't send custom headers, and http is blocked on an https site
        feed = feeds.get((cid, s.get('feed'))) or main_feed.get(cid)
        if not feed or feed.get('languages') != ['eng']:
            continue   # English only (channels that also air in other languages are left out)
        labels = s.get('labels') or []
        geo, part = 'Geo-blocked' in labels, 'Not 24/7' in labels
        q = int(re.sub(r'\D', '', s.get('quality') or '') or 0)
        c = out.get(cid)
        if not c:
            logo = (logos.get((cid, feed['id'])) or logos.get((cid, None)) or (0, ''))[1]
            cats = sorted({CAT[x] for x in ch.get('categories') or [] if x in CAT}) or ['general']
            c = out[cid] = {'id': cid, 'name': ch['name'], 'logo': logo, 'cc': (ch.get('country') or '').lower(), 'cats': cats,
                            'net': ch.get('network') or '', 'urls': [], 'q': 0, 'geo': True, 'part': True, 'epg': []}
        c['urls'].append((geo, part, url))
        c['q'] = max(c['q'], q)
        c['geo'] = c['geo'] and geo
        c['part'] = c['part'] and part
        c['epg'].append(f"{cid}@{feed['id']}")
        m = re.search(r'jmp2\.uk/(plu|sam)-([^./?]+)', url)
        if m:
            c['epg'].append(f'{m.group(1)}:{m.group(2)}')
    for c in out.values():
        c['urls'] = [u for _, _, u in sorted(c['urls'])]   # streams that aren't region-locked / part-time first
        c['epg'] = sorted(set(c['epg']))
    return out


def ts(s):  # "20261220030723 +0000" → unix seconds
    return int(datetime.strptime(s[:20].strip(), '%Y%m%d%H%M%S %z').timestamp()) if ' ' in s.strip() else \
        int(datetime.strptime(s[:14], '%Y%m%d%H%M%S').replace(tzinfo=timezone.utc).timestamp())


def build_epg(chs):
    want = {}   # guide key → our channel id
    for c in chs.values():
        for k in c['epg']:
            want[k] = c['id']
    now, until = time.time(), time.time() + HOURS_AHEAD * 3600
    progs = {}
    for url, kind in GUIDES:
        try:
            raw = get(url, timeout=180)
        except Exception as e:   # a guide being down shouldn't stop the rest
            print('guide failed:', url, e, file=sys.stderr)
            continue
        n = 0
        for _, el in ET.iterparse(io.BytesIO(raw), events=('end',)):
            if el.tag != 'programme':
                if el.tag == 'channel':
                    el.clear()
                continue
            gid = el.get('channel') or ''
            key = gid if kind == 'iptv' else f'{kind}:{gid}'
            cid = want.get(key)
            if not cid and kind == 'iptv':
                cid = want.get(gid.split('@')[0] + '@SD')
            if cid:
                try:
                    a, b = ts(el.get('start')), ts(el.get('stop'))
                except Exception:
                    a = b = 0
                if b > now and a < until:
                    t = (el.findtext('title') or '').strip()
                    if t and not ADULT.search(t):
                        sub = (el.findtext('sub-title') or '').strip()
                        desc = re.sub(r'\s+', ' ', (el.findtext('desc') or '').strip())
                        if len(desc) > 120:
                            desc = desc[:117].rsplit(' ', 1)[0] + '…'
                        icon = el.find('icon')
                        img = icon.get('src') if icon is not None and (icon.get('src') or '').startswith('https://') else ''
                        progs.setdefault(cid, {})[a] = [a, b, t, sub, desc, img]
                        n += 1
            el.clear()
        print(f'{url}: {n} programmes', file=sys.stderr)
    out = {}
    for cid, d in progs.items():
        out[cid] = [d[k] for k in sorted(d)][:MAX_PROGS]
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    chs = build_channels()
    epg = build_epg(chs)
    gen = int(time.time())
    lst = sorted(chs.values(), key=lambda c: c['name'].lower())
    for c in lst:
        c.pop('epg')
        c['guide'] = c['id'] in epg
    with open(os.path.join(OUT, 'tv.json'), 'w') as f:
        json.dump({'v': 1, 'generated': gen, 'channels': lst}, f, separators=(',', ':'), ensure_ascii=False)
    with open(os.path.join(OUT, 'epg.json'), 'w') as f:
        json.dump({'v': 1, 'generated': gen, 'ch': epg}, f, separators=(',', ':'), ensure_ascii=False)
    print(f'{len(lst)} English channels, guide for {len(epg)}', file=sys.stderr)


if __name__ == '__main__':
    main()
