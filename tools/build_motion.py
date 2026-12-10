#!/usr/bin/env python3
"""PassAura motion builder.
Reads web_src/motion/*.json (SVGator project documents: the same JSON the SVGator MCP / editor uses) and writes
web_src/src/js/pa-motion-data.js : animated SVG strings (SMIL, no library, works in the Android WebView).

Edit a scene by changing its JSON (durations / keyframe times / values / easing / colours), then:  python3 tools/build_motion.py
(build_web.py runs it automatically.)  Channels supported: transform.scale / rotate (around transform.origin), compositing.opacity,
stroke.dashOffset.  Paths = SVGator node lists (x,y,start,end), paints = colour / linear / radial gradient.
"""
import json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'web_src', 'motion')
OUT = os.path.join(ROOT, 'web_src', 'src', 'js', 'pa-motion-data.js')

def num(v):
    s = ('%.3f' % v).rstrip('0').rstrip('.')
    return s if s else '0'

def rgba(c):
    return 'rgb(%d,%d,%d)' % (c['r'], c['g'], c['b']), c.get('a', 1)

def path_d(nodes):
    d = 'M%s %s' % (num(nodes[0]['x']), num(nodes[0]['y']))
    for i in range(1, len(nodes)):
        p, c = nodes[i - 1], nodes[i]
        if 'end' in p or 'start' in c:
            e = p.get('end', {'x': p['x'], 'y': p['y']}); s = c.get('start', {'x': c['x'], 'y': c['y']})
            d += 'C%s %s %s %s %s %s' % (num(e['x']), num(e['y']), num(s['x']), num(s['y']), num(c['x']), num(c['y']))
        else:
            d += 'L%s %s' % (num(c['x']), num(c['y']))
    return d

def paint(p, defs, gid):
    if not p or p.get('type') == 'none': return 'none', 1
    t = p['type']
    if t == 'color': return rgba(p['value'])
    v = p['value']
    stops = ''.join('<stop offset="%s" stop-color="%s" stop-opacity="%s"/>' % (num(s['offset']), rgba(s['color'])[0], num(s['color'].get('a', 1))) for s in v['stops'])
    if t == 'linear-gradient':
        defs.append('<linearGradient id="%s" x1="%s" y1="%s" x2="%s" y2="%s">%s</linearGradient>' % (gid, num(v['from']['x']), num(v['from']['y']), num(v['to']['x']), num(v['to']['y']), stops))
    else:
        defs.append('<radialGradient id="%s" cx="%s" cy="%s" r="%s">%s</radialGradient>' % (gid, num(v['center']['x']), num(v['center']['y']), num(v['radius']), stops))
    return 'url(#%s)' % gid, 1

def spline(e):
    if not e or e.get('type') == 'linear' or e.get('type') == 'steps': return '0 0 1 1'
    v = e['value']
    return '%s %s %s %s' % (num(v['from']['x']), num(v['from']['y']), num(v['to']['x']), num(v['to']['y']))

def smil(attr, keys, dur, loop, fmt, transform=None):
    """keys: [{time,value,easing}] -> <animate> / <animateTransform> with spline timing, held before the first key and after the last."""
    ks = sorted(keys, key=lambda k: k['time'])
    pts = []                                   # (time, value, spline-to-next)
    if ks[0]['time'] > 0: pts.append((0, ks[0]['value'], '0 0 1 1'))
    for i, k in enumerate(ks): pts.append((k['time'], k['value'], spline(k.get('easing'))))
    if pts[-1][0] < dur: pts.append((dur, pts[-1][1], '0 0 1 1'))
    vals = ';'.join(fmt(p[1]) for p in pts)
    times = ';'.join(num(p[0] / float(dur)) for p in pts)
    splines = ';'.join(p[2] for p in pts[:-1])
    common = 'dur="%sms" begin="0s" values="%s" keyTimes="%s" calcMode="spline" keySplines="%s" %s' % (
        num(dur), vals, times, splines, 'repeatCount="indefinite"' if loop else 'fill="freeze"')
    if transform: return '<animateTransform attributeName="transform" type="%s" %s/>' % (transform, common)
    return '<animate attributeName="%s" %s/>' % (attr, common)

def build_scene(name, doc):
    dur = doc['animation']['duration']; loop = doc['animation'].get('iterations', 1) == 0
    defs = []; counter = [0]
    def element(el):
        counter[0] += 1; uid = '%s%d' % (name, counter[0])
        pr = el.get('properties', {}); an = el.get('animators', {})
        origin = (pr.get('transform') or {}).get('origin', {'x': 0, 'y': 0})
        ox, oy = origin['x'], origin['y']
        if el['type'] == 'g':
            inner = ''.join(element(c) for c in el.get('children', []))
        else:
            sh = pr['shape']['path']; fl = pr.get('fill') or {}; st = pr.get('stroke') or {}
            fcol, fa = paint(fl.get('paint'), defs, uid + 'f'); scol, sa = paint(st.get('paint'), defs, uid + 's')
            attrs = 'd="%s" fill="%s"' % (path_d(sh), fcol)
            if fa != 1: attrs += ' fill-opacity="%s"' % num(fa)
            if scol != 'none':
                attrs += ' stroke="%s" stroke-width="%s" stroke-linecap="%s" stroke-linejoin="%s"' % (scol, num(st.get('width', 1)), st.get('lineCap', 'butt'), st.get('lineJoin', 'miter'))
                if st.get('dashArray'): attrs += ' stroke-dasharray="%s"' % ' '.join(num(x) for x in st['dashArray'])
                attrs += ' stroke-dashoffset="%s"' % num(st.get('dashOffset', 0))
            kids = ''
            da = an.get('stroke', {}).get('dashOffset')
            if da and not da.get('disabled'): kids += smil('stroke-dashoffset', da['keys'], dur, loop, num)
            inner = '<path %s>%s</path>' % (attrs, kids)
        t = an.get('transform', {})
        sc = t.get('scale'); ro = t.get('rotate'); op = an.get('compositing', {}).get('opacity')
        if ro and not ro.get('disabled'):
            inner = '<g>%s%s</g>' % (smil(None, ro['keys'], dur, loop, lambda v: '%s %s %s' % (num(v), num(ox), num(oy)), 'rotate'), inner)
        if sc and not sc.get('disabled'):
            inner = '<g transform="translate(%s %s)"><g>%s<g transform="translate(%s %s)">%s</g></g></g>' % (
                num(ox), num(oy), smil(None, sc['keys'], dur, loop, lambda v: '%s %s' % (num(v['x']), num(v['y'])), 'scale'), num(-ox), num(-oy), inner)
        if op and not op.get('disabled'):
            inner = '<g>%s%s</g>' % (smil('opacity', op['keys'], dur, loop, num), inner)
        return inner
    body = ''.join(element(c) for c in doc['children'])
    w = doc['properties']['shape']['size']
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %s %s" width="100%%" height="100%%" aria-hidden="true">'
            '<defs>%s</defs>%s</svg>') % (num(w['width']), num(w['height']), ''.join(defs), body)

def main():
    scenes = {}
    for f in sorted(os.listdir(SRC)):
        if f.endswith('.json'):
            scenes[f[:-5]] = build_scene(f[:-5], json.load(open(os.path.join(SRC, f), encoding='utf-8')))
    js = '/* GENERATED by tools/build_motion.py from web_src/motion/*.json - edit the JSON, not this file. */\nwindow.PA_MOTION_SCENES = %s;\n' % json.dumps(scenes, ensure_ascii=False)
    open(OUT, 'w', encoding='utf-8').write(js)
    print('motion: %d scenes -> %s (%d KB)' % (len(scenes), os.path.relpath(OUT, ROOT), len(js) // 1024))

if __name__ == '__main__':
    main()
