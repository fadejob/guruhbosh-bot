"""Render QOLLANMA.md to public/qollanma.html (served at /qollanma.html)."""
import re, html
md = open('QOLLANMA.md', encoding='utf8').read().splitlines()
def inline(s):
    s = html.escape(s, quote=False)
    s = re.sub(r'`([^`]+)`', r'<code>\1</code>', s)
    s = re.sub(r'\*\*([^*]+)\*\*', r'<b>\1</b>', s)
    return re.sub(r'(https?://[^\s<)]+)', r'<a href="\1">\1</a>', s)
out, i = [], 0
while i < len(md):
    l = md[i]
    if l.startswith('# '): out.append(f'<h1>{inline(l[2:])}</h1>')
    elif l.startswith('## '): out.append(f'<h2>{inline(l[3:])}</h2>')
    elif l.startswith('|'):
        rows = []
        while i < len(md) and md[i].startswith('|'):
            if not re.match(r'^\|[-| ]+\|$', md[i]): rows.append([c.strip() for c in md[i].strip('|').split('|')])
            i += 1
        i -= 1
        out.append('<table><tr>' + ''.join(f'<th>{inline(c)}</th>' for c in rows[0]) + '</tr>' + ''.join('<tr>' + ''.join(f'<td>{inline(c)}</td>' for c in r) + '</tr>' for r in rows[1:]) + '</table>')
    elif l.startswith('- '):
        items = []
        while i < len(md) and md[i].startswith('- '): items.append(md[i][2:]); i += 1
        i -= 1
        out.append('<ul>' + ''.join(f'<li>{inline(x)}</li>' for x in items) + '</ul>')
    elif l.strip(): out.append(f'<p>{inline(l)}</p>')
    i += 1
css = """:root{color-scheme:light dark;--bg:#fafaf9;--fg:#1c1917;--mut:#57534e;--line:#e7e5e4;--card:#fff;--acc:#7c3aed}
@media (prefers-color-scheme:dark){:root{--bg:#0c0a09;--fg:#f5f5f4;--mut:#a8a29e;--line:#292524;--card:#1c1917;--acc:#a78bfa}}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:760px;margin:0 auto;padding:32px 18px 64px}
h1{font-size:28px;margin:0 0 6px} h2{font-size:19px;margin:34px 0 10px;padding-top:14px;border-top:1px solid var(--line)}
ul{padding-left:20px} a{color:var(--acc)}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:10px;overflow:hidden;font-size:15px}
th,td{text-align:left;padding:9px 12px;border-bottom:1px solid var(--line);vertical-align:top} th{color:var(--mut);font-weight:500;font-size:13px}
tr:last-child td{border-bottom:0}
code{font:14px ui-monospace,Consolas,monospace;background:color-mix(in srgb,var(--acc) 12%,transparent);padding:1px 6px;border-radius:5px;white-space:nowrap}"""
page = f'<!DOCTYPE html>\n<html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">\n<title>GURUHBOSH — qo\'llanma</title>\n<style>\n{css}\n</style></head><body><main>\n' + '\n'.join(out) + '\n</main></body></html>\n'
open('public/qollanma.html', 'w', encoding='utf8').write(page)
print('ok', len(page))
