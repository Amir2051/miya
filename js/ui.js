// Safe mini-markdown and holographic panels.

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Markdown subset → HTML. Everything is escaped first; only safe tags are produced. */
export function md(src) {
  const blocks = [];
  let s = esc(src).replace(/```(\w*)\n?([\s\S]*?)```/g, (_, l, code) => { blocks.push(`<pre><code>${code}</code></pre>`); return `\u0000${blocks.length - 1}\u0000`; });
  const lines = s.split('\n'); const out = []; let list = null, table = null;
  const inline = t => t
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
  const flush = () => { if (list) { out.push(`<${list.t}>${list.items.join('')}</${list.t}>`); list = null; } if (table) { out.push(`<table>${table.join('')}</table>`); table = null; } };
  for (const raw of lines) {
    const l = raw.trimEnd();
    let m;
    if ((m = l.match(/^\s*[-*•]\s+(.*)/))) { if (!list || list.t !== 'ul') { flush(); list = { t: 'ul', items: [] }; } list.items.push(`<li>${inline(m[1])}</li>`); continue; }
    if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { if (!list || list.t !== 'ol') { flush(); list = { t: 'ol', items: [] }; } list.items.push(`<li>${inline(m[1])}</li>`); continue; }
    if (/^\s*\|.*\|\s*$/.test(l)) {
      if (/^\s*\|[\s:|-]+\|\s*$/.test(l)) continue;
      if (!table) { flush(); table = []; }
      const cells = l.trim().slice(1, -1).split('|').map(c => inline(c.trim()));
      table.push(`<tr>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`); continue;
    }
    flush();
    if ((m = l.match(/^#{1,4}\s+(.*)/))) { out.push(`<b>${inline(m[1])}</b>`); continue; }
    out.push(l ? inline(l) : '');
  }
  flush();
  return out.join('<br>').replace(/(<\/(ul|ol|table|pre)>)<br>/g, '$1').replace(/<br>(<(ul|ol|table|pre))/g, '$1')
    .replace(/\u0000(\d+)\u0000/g, (_, i) => blocks[i]);
}

let z = 10, count = 0;
/** Opens a draggable holographic panel. content: markdown string or a DOM node. Returns the panel. */
export function panel(title, content, { id, width } = {}) {
  const host = document.getElementById('panels');
  if (id) document.getElementById(id)?.remove();
  const el = document.createElement('div');
  el.className = 'holo'; if (id) el.id = id;
  if (width) el.style.width = width;
  const n = count++ % 5;
  el.style.left = `${Math.max(12, innerWidth / 2 - 210 + (n - 2) * 40)}px`;
  el.style.top = `${90 + n * 34}px`;
  el.style.zIndex = ++z;
  const head = document.createElement('header');
  const ttl = document.createElement('span'); ttl.textContent = String(title).toUpperCase().slice(0, 60);
  const x = document.createElement('button'); x.textContent = '✕'; x.title = 'Close'; x.onclick = () => el.remove();
  head.append(ttl, x);
  const body = document.createElement('div'); body.className = 'body';
  if (typeof content === 'string') body.innerHTML = md(content); else body.append(content);
  el.append(head, body);
  host.append(el);
  // drag
  let dx = 0, dy = 0, drag = false;
  head.addEventListener('pointerdown', e => { if (e.target === x) return; drag = true; dx = e.clientX - el.offsetLeft; dy = e.clientY - el.offsetTop; el.style.zIndex = ++z; head.setPointerCapture(e.pointerId); });
  head.addEventListener('pointermove', e => { if (!drag) return; el.style.left = `${Math.min(innerWidth - 60, Math.max(-200, e.clientX - dx))}px`; el.style.top = `${Math.min(innerHeight - 40, Math.max(0, e.clientY - dy))}px`; });
  head.addEventListener('pointerup', () => { drag = false; });
  return el;
}
