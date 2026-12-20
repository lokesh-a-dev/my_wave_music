#!/usr/bin/env python3
"""Builds the Live TV data the app loads:

  data/tv.json   English-only channels that a browser can play (from the public iptv-org API)
  data/epg.json  TV guide: what's on now and next for the next ~10 hours, with show pictures

Runs on GitHub Actions every few hours (.github/workflows/tv-data.yml) and can be run by hand:
    python3 tools/build_tv.py

Only free, public sources are used:
  - https://iptv-org.github.io/api/  (channels, feeds, streams, logos, blocklist)
  - guide data in the standard XMLTV format from epg.kanya.io (iptv-org channel ids) and i.mjh.nz (Plex, Samsung TV Plus
    and Roku guides, matched to our channels by name)

Every stream is checked (does it answer, and may a web page play it?) so dead ones never reach the app.
Streams through "jmp2.uk" are left out: that relay hands out US-only Pluto / Samsung sessions to anyone, which gets
around the services' own country limits.
"""
import gzip, io, json, os, re, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

API = 'https://iptv-org.github.io/api/'
GUIDES = [  # (url, how its channel ids map to ours: iptv-org ids, or by channel name for channels still without a guide)
    ('https://epg.kanya.io/us/guide.xml.gz', 'iptv'),
    ('https://i.mjh.nz/SamsungTVPlus/all.xml.gz', 'name'),
    ('https://i.mjh.nz/Plex/all.xml.gz', 'name'),
    ('https://i.mjh.nz/Roku/all.xml.gz', 'name'),
]
SITE = 'https://lokesh-a-dev.github.io'   # the app's address: streams must allow web pages from here (CORS)
RELAY = re.compile(r'^https://jmp2\.uk/')
# Paid channels: what shows up for them in public lists are copies taken from cable / satellite apps, not the broadcaster's own free stream.
PAID = re.compile(r'^(sun |sun tv|ktv|adithya|chutti|zee |colors|star |vijay|history tv18|travelxp|kalaignar|isai aruvi|sirippoli|chithiram|movies now|jaya |murasu)', re.I)
PAID_NET = {'Colors', 'JioStar', 'Kalaignar TV', 'Times Network', 'Sun TV Network', 'Zee', 'Star India', 'Viacom18'}
RESTREAM = re.compile(r'tataplay|tatasky|jalworld|raw\.githubusercontent|vercel\.app|/28072023/', re.I)


def norm(name):   # "Sky News HD" / "SKY NEWS" → "skynews"
    return re.sub(r'\b(hd|tv|channel|the|us|usa)\b', '', re.sub(r'[^a-z0-9 ]', ' ', (name or '').lower())).replace(' ', '')


EN_CC = ('US', 'GB', 'CA', 'IN', 'AU', 'IE', 'NZ', 'SG')   # Samsung guide ids start with the country: prefer these
FOREIGN = set('de la el los las una del por para con und der die das nicht ist le les des une est il della che sono het een och på og di gli nel per un dei delle sua suo ein eine im zu se lo y en du au'.split())
ENGLISH = set('the and of a to in is with for on his her their from at an'.split())


def english(text):
    w = re.findall(r"[a-zà-ÿ']+", (text or '').lower())
    f, e = sum(x in FOREIGN for x in w), sum(x in ENGLISH for x in w)
    return f < 2 or e > f


def pick_names(raw, byname, covered):
    """guide channel id → our channel id, one guide channel per channel (the US / UK / … version when there are several)."""
    best = {}
    for gid, name in re.findall(rb'<channel id="([^"]+)">\s*<display-name[^>]*>([^<]*)<', raw):
        gid, name = gid.decode(), name.decode('utf-8', 'replace')
        cid = byname.get(norm(name))
        if not cid or cid in covered:
            continue
        score = 0 if gid[:2] in EN_CC else 1
        if cid not in best or score < best[cid][0]:
            best[cid] = (score, gid)
    return {gid: cid for cid, (_, gid) in best.items()}


def probe(url):
    """(works, web) for one stream: the playlist answers, and a web page may read it.
    web=False streams can still play in browsers with built-in HLS (Safari, Samsung Internet)."""
    def fetch(u):
        req = urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36', 'Origin': SITE})
        with urllib.request.urlopen(req, timeout=10) as r:
            body = r.read(200_000).decode('utf-8', 'replace')
            acao = r.headers.get('Access-Control-Allow-Origin') or ''
            return r.status, body, acao in ('*', SITE), r.geturl()
    try:
        st, body, web, final = fetch(url)
        if st != 200 or '#EXTM3U' not in body[:200]:
            return False, False
        if '#EXT-X-STREAM-INF' in body:   # a master playlist: the first variant has to answer too
            v = next((l.strip() for l in body.splitlines() if l.strip() and not l.startswith('#')), '')
            if v:
                st2, body2, web2, _ = fetch(urllib.parse.urljoin(final, v))
                if st2 != 200 or '#EXT' not in body2[:300]:
                    return False, False
                web = web and web2
        return True, web
    except Exception:
        return False, False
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
        if not url.startswith('https://') or s.get('user_agent') or s.get('referrer') or RELAY.match(url) or RESTREAM.search(url):
            continue   # browsers can't send custom headers, and http is blocked on an https site
        feed = feeds.get((cid, s.get('feed'))) or main_feed.get(cid)
        langs = (feed or {}).get('languages') or []
        if langs == ['eng']:
            lang = 'en'
        elif langs[:1] == ['tam']:
            lang = 'ta'   # Tamil (channels that are mainly another language are left out)
            if PAID.search(ch.get('name') or '') or (ch.get('network') or '') in PAID_NET:
                continue
        else:
            continue
        labels = s.get('labels') or []
        geo, part = 'Geo-blocked' in labels, 'Not 24/7' in labels
        q = int(re.sub(r'\D', '', s.get('quality') or '') or 0)
        c = out.get(cid)
        if not c:
            logo = (logos.get((cid, feed['id'])) or logos.get((cid, None)) or (0, ''))[1]
            cats = sorted({CAT[x] for x in ch.get('categories') or [] if x in CAT}) or ['general']
            c = out[cid] = {'id': cid, 'name': ch['name'], 'logo': logo, 'cc': (ch.get('country') or '').lower(), 'cats': cats,
                            'net': ch.get('network') or '', 'lang': lang, 'urls': [], 'q': 0, 'geo': True, 'part': True, 'epg': []}
        c['urls'].append((geo, part, url))
        c['q'] = max(c['q'], q)
        c['geo'] = c['geo'] and geo
        c['part'] = c['part'] and part
        c['epg'].append(f"{cid}@{feed['id']}")
    for c in out.values():
        c['urls'] = [u for _, _, u in sorted(c['urls'])]   # streams that aren't region-locked / part-time first
        c['epg'] = sorted(set(c['epg']))
    check_streams(out)
    return out


def check_streams(out):
    """Drop streams that don't answer; put ones a web page can play first. Skipped if the network itself looks broken."""
    urls = sorted({u for c in out.values() for u in c['urls']})
    with ThreadPoolExecutor(64) as ex:
        res = dict(zip(urls, ex.map(probe, urls)))
    good = sum(1 for ok, _ in res.values() if ok)
    print(f'streams: {good}/{len(urls)} answer, {sum(1 for ok, w in res.values() if ok and w)} playable in any browser', file=sys.stderr)
    if good < len(urls) * 0.2:
        print('too few streams answered: keeping the list unchecked', file=sys.stderr)
        return
    for cid in list(out):
        c = out[cid]
        ok = [u for u in c['urls'] if res[u][0]]
        if not ok:
            del out[cid]
            continue
        c['urls'] = sorted(ok, key=lambda u: not res[u][1])   # web-playable first (stable: keeps the earlier order)
        c['web'] = any(res[u][1] for u in ok)


def ts(s):  # "20261220030723 +0000" → unix seconds
    return int(datetime.strptime(s[:20].strip(), '%Y%m%d%H%M%S %z').timestamp()) if ' ' in s.strip() else \
        int(datetime.strptime(s[:14], '%Y%m%d%H%M%S').replace(tzinfo=timezone.utc).timestamp())


def build_epg(chs):
    want = {}   # guide key → our channel id
    for c in chs.values():
        for k in c['epg']:
            want[k] = c['id']
    byname = {}
    for c in chs.values():
        byname.setdefault(norm(c['name']), c['id'])
    now, until = time.time(), time.time() + HOURS_AHEAD * 3600
    progs = {}
    for url, kind in GUIDES:
        try:
            raw = get(url, timeout=180)
        except Exception as e:   # a guide being down shouldn't stop the rest
            print('guide failed:', url, e, file=sys.stderr)
            continue
        n = 0
        names = pick_names(raw, byname, set(progs)) if kind == 'name' else {}   # by name: only channels no earlier guide covered
        for _, el in ET.iterparse(io.BytesIO(raw), events=('end',)):
            if el.tag != 'programme':
                if el.tag == 'channel':
                    el.clear()
                continue
            gid = el.get('channel') or ''
            if kind == 'name':
                cid = names.get(gid)
            else:
                cid = want.get(gid) or want.get(gid.split('@')[0] + '@SD')
            if cid:
                try:
                    a, b = ts(el.get('start')), ts(el.get('stop'))
                except Exception:
                    a = b = 0
                if b > now and a < until:
                    t = (el.findtext('title') or '').strip()
                    sub = (el.findtext('sub-title') or '').strip()
                    desc = re.sub(r'\s+', ' ', (el.findtext('desc') or '').strip())
                    if t and not ADULT.search(t) and english(f'{t} {sub} {desc}'):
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
    print(f"{len(lst)} channels ({sum(c['lang'] == 'ta' for c in lst)} Tamil), guide for {len(epg)}", file=sys.stderr)


if __name__ == '__main__':
    main()
