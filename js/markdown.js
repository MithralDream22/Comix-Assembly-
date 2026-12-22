// A small, safe Markdown renderer for notes: headings, paragraphs, lists and checklists, quotes,
// code blocks, rules, tables are left as text. Inline: images, links, **bold**, *italic*, ~~strike~~,
// `code`. Everything is escaped first, so a note can never inject HTML.
//
// Images are emitted as <img data-md-src="…"> and resolved by the caller (comix:<asset> is one of
// the comic's images, image:<id> is an AI Atelier image, http(s) URLs load as they are).

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(src) {
  const codes = [];
  let s = esc(src).replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, alt, url) => `<img data-md-src="${url}" alt="${alt}" title="${alt}">`);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text, url) => (/^(https?:|mailto:)/i.test(url) ? `<a href="${url}" target="_blank" rel="noopener">${text}</a>` : text));
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, (_, pre, url) => `${pre}<a href="${url}" target="_blank" rel="noopener">${url}</a>`);
  s = s.replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (_, a, b) => `<strong>${a || b}</strong>`);
  s = s.replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, '$1<em>$2</em>').replace(/(^|[^_\w])_([^_\s][^_]*?)_(?!\w)/g, '$1<em>$2</em>');
  s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[+i]}</code>`);
}

/** Markdown → HTML. Checkboxes carry data-task="n" (their order in the source) so they can be toggled. */
export function renderMarkdown(src) {
  const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0, task = 0, para = [];
  const flush = () => { if (para.length) { out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; } };
  while (i < lines.length) {
    const ln = lines[i];
    const fence = /^\s*(```|~~~)\s*([\w-]*)\s*$/.exec(ln);
    if (fence) {
      flush();
      const body = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i++;
      out.push(`<pre${fence[2] ? ` data-lang="${esc(fence[2])}"` : ''}><code>${esc(body.join('\n'))}</code></pre>`);
      continue;
    }
    if (!ln.trim()) { flush(); i++; continue; }
    const hd = /^(#{1,6})\s+(.*)$/.exec(ln);
    if (hd) { flush(); out.push(`<h${hd[1].length}>${inline(hd[2])}</h${hd[1].length}>`); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(ln)) { flush(); out.push('<hr>'); i++; continue; }
    if (/^\s*>/.test(ln)) {
      flush();
      const body = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${renderMarkdown(body.join('\n'))}</blockquote>`);
      continue;
    }
    const li = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(ln);
    if (li) {
      flush();
      const ordered = /\d/.test(li[2]), items = [];
      while (i < lines.length) {
        const m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]);
        if (!m) { if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && items.length) { items[items.length - 1].text += '\n' + lines[i].trim(); i++; continue; } break; }
        items.push({ depth: Math.floor(m[1].replace(/\t/g, '  ').length / 2), text: m[3] });
        i++;
      }
      let html = '', depth = -1;
      const tag = ordered ? 'ol' : 'ul';
      for (const it of items) {
        while (depth < it.depth) { html += `<${tag}>`; depth++; }
        while (depth > it.depth) { html += `</li></${tag}>`; depth--; }
        if (html.endsWith('</span>') || html.endsWith('</li>') || /<\/(p|span)>$/.test(html)) html += '</li>';
        const t = /^\[([ xX])\]\s+(.*)$/s.exec(it.text);
        const body = (x) => x.split('\n').map(inline).join('<br>');
        html += t ? `<li class="task"><input type="checkbox" data-task="${task++}"${t[1] !== ' ' ? ' checked' : ''}><span>${body(t[2])}</span>` : `<li><span>${body(it.text)}</span>`;
      }
      html += '</li>';
      while (depth > 0) { html += `</${tag}></li>`; depth--; }
      out.push(html + `</${tag}>`);
      continue;
    }
    para.push(ln);
    i++;
  }
  flush();
  return out.join('\n');
}

/** Flip the n-th checklist box in the Markdown source. */
export function toggleTask(src, n) {
  let k = -1;
  return String(src).replace(/^(\s*(?:[-*+]|\d+[.)])\s+)\[([ xX])\]/gm, (m, pre, c) => (++k === n ? `${pre}[${c === ' ' ? 'x' : ' '}]` : m));
}

/** Images referenced by a note: [{url, alt}]. */
export function imageRefs(src) {
  return [...String(src || '').matchAll(/!\[([^\]]*)\]\(([^)\s]+)\)/g)].map((m) => ({ alt: m[1], url: m[2] }));
}
