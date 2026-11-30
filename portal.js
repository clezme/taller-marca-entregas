(function () {
  'use strict';
  const $ = (s) => document.querySelector(s),
    enc = new TextEncoder(),
    dec = new TextDecoder(),
    arrival = $('#arrival'),
    list = $('#files');
  const bid = new URLSearchParams(location.search).get('b'),
    keyText = new URLSearchParams(location.hash.slice(1)).get('k');
  let key,
    manifest,
    notice,
    previewURL,
    manualURL,
    group = '';
  const library = window.TallerLibrary;
  function announce(s) {
    const el = $('#message');
    clearTimeout(notice);
    el.hidden = !s;
    el.textContent = s;
    if (s)
      notice = setTimeout(() => {
        el.hidden = true;
      }, 6500);
  }
  function el(name, cls, txt) {
    const element = document.createElement(name);
    if (cls) element.className = cls;
    if (txt !== undefined) element.textContent = txt;
    return element;
  }
  function size(n) {
    return n >= 1048576
      ? (n / 1048576).toFixed(1) + ' MB'
      : Math.max(1, Math.round(n / 1024)) + ' KB';
  }
  async function fetchPlain(relative, aad, optional) {
    const response = await fetch('b/' + bid + '/' + relative, {
      cache: relative.includes('?') ? 'no-store' : 'default',
      credentials: 'omit',
      referrerPolicy: 'no-referrer'
    });
    if (optional && response.status === 404) return null;
    if (!response.ok) throw new Error('El archivo todavía no está publicado o fue retirado.');
    const data = new Uint8Array(await response.arrayBuffer());
    if (data.length < 28) throw new Error('El archivo está incompleto.');
    return new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: data.subarray(0, 12),
          additionalData: enc.encode(bid + '/' + aad),
          tagLength: 128
        },
        key,
        data.subarray(12)
      )
    );
  }
  async function fileParts(f) {
    const parts = [];
    let n = 0;
    for (const id of f.chunks) {
      if (!/^[a-f\d]{64}$/.test(id)) throw new Error('Índice de entrega incorrecto.');
      const part = await fetchPlain((f.extra ? 'e/' : 'd/') + id + '.bin', id);
      parts.push(part);
      n += part.length;
    }
    if (n !== f.bytes) throw new Error('La descarga no coincide con el tamaño publicado.');
    return parts;
  }
  function save(blob, name) {
    const a = el('a');
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  async function action(button, fn) {
    button.disabled = true;
    try {
      await fn();
    } catch (err) {
      announce(err.message || 'No se pudo descargar el archivo.');
    } finally {
      button.disabled = false;
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  function zipRecord(bytes, fields) {
    const out = new Uint8Array(bytes),
      dv = new DataView(out.buffer);
    for (const [off, val, len] of fields) dv[len === 4 ? 'setUint32' : 'setUint16'](off, val, true);
    return out;
  }
  async function downloadZIP() {
    const body = [],
      central = [];
    let offset = 0,
      centralSize = 0;
    for (let i = 0; i < manifest.files.length; i++) {
      const f = manifest.files[i];
      announce('Preparando ' + (i + 1) + ' de ' + manifest.files.length + '…');
      const name = enc.encode(f.downloadPath || f.path),
        parts = await fileParts(f);
      let c = 0xffffffff;
      for (const p of parts) for (const x of p) c = crcTable[(c ^ x) & 255] ^ (c >>> 8);
      c = (c ^ 0xffffffff) >>> 0;
      const local = zipRecord(30, [
        [0, 0x04034b50, 4],
        [4, 20, 2],
        [6, 2048, 2],
        [12, 33, 2],
        [14, c, 4],
        [18, f.bytes, 4],
        [22, f.bytes, 4],
        [26, name.length, 2]
      ]);
      const head = zipRecord(46, [
        [0, 0x02014b50, 4],
        [4, 20, 2],
        [6, 20, 2],
        [8, 2048, 2],
        [14, 33, 2],
        [16, c, 4],
        [20, f.bytes, 4],
        [24, f.bytes, 4],
        [28, name.length, 2],
        [42, offset, 4]
      ]);
      body.push(local, name, ...parts);
      central.push(head, name);
      offset += local.length + name.length + f.bytes;
      centralSize += head.length + name.length;
    }
    const n = manifest.files.length,
      end = zipRecord(22, [
        [0, 0x06054b50, 4],
        [8, n, 2],
        [10, n, 2],
        [12, centralSize, 4],
        [16, offset, 4]
      ]);
    save(
      new Blob(body.concat(central, [end]), { type: 'application/zip' }),
      (manifest.brand.replace(/[\\/:*?"<>|]/g, '-') || 'Marca') + '.zip'
    );
    announce('ZIP preparado.');
  }
  function render() {
    const term = $('#search').value.toLocaleLowerCase(),
      format = $('#format').value,
      variant = $('#variant').value,
      color = $('#color').value;
    const rows = manifest.files.filter(
      (f) =>
        (!format || format === f.format) &&
        (!variant || variant === f.variant) &&
        (!color || color === f.color) &&
        (!group || group === f.group) &&
        [f.name, f.path, f.color, f.usage, f.mode, f.group]
          .join(' ')
          .toLocaleLowerCase()
          .includes(term)
    );
    list.textContent = '';
    $('#count').textContent = rows.length + ' de ' + manifest.files.length;
    if (!rows.length) {
      list.appendChild(el('p', '', 'Ningún archivo coincide con la búsqueda.'));
      return;
    }
    for (const f of rows) {
      const row = el('div', 'file'),
        title = el('div');
      title.append(
        el('strong', '', f.name),
        el(
          'small',
          '',
          [f.variant, f.color, f.mode, f.size ? f.size + ' px' : '', size(f.bytes)]
            .filter(Boolean)
            .join(' · ')
        )
      );
      if (f.usage) title.appendChild(el('small', '', f.usage));
      const b = el('button', '', 'Descargar');
      b.setAttribute('aria-label', 'Descargar ' + f.name);
      b.onclick = () =>
        action(b, async () => {
          const parts = await fileParts(f);
          save(new Blob(parts), f.name);
          announce('Descarga preparada.');
        });
      row.append(el('span', 'ftype', f.format), title, b);
      if (manifest.relay)
        window.TallerComments.add(row, { model: manifest, key, bid, file: f.path });
      list.appendChild(row);
    }
  }
  function options(id, field) {
    const select = $(id);
    for (const value of Array.from(
      new Set(manifest.files.map((f) => f[field]).filter(Boolean))
    ).sort())
      select.add(new Option(value, value));
    select.onchange = render;
  }
  async function open() {
    if (!bid && !keyText) return;
    if (!/^[a-f\d]{32}$/.test(bid || '') || !/^[A-Za-z\d_-]{43}$/.test(keyText || ''))
      throw new Error(
        'El enlace está incompleto. Pedile al estudio el enlace completo, incluida la clave después de #.'
      );
    if (!window.crypto || !crypto.subtle)
      throw new Error('Abrí el enlace HTTPS en un navegador actualizado.');
    const bytes = Uint8Array.from(atob(keyText.replace(/-/g, '+').replace(/_/g, '/') + '='), (c) =>
      c.charCodeAt(0)
    );
    key = await crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, [
      'encrypt',
      'decrypt'
    ]);
    $('#arrival-text').textContent = 'Abriendo la entrega de tu marca…';
    const decoded = await fetchPlain('manifest.bin?r=' + Date.now(), 'manifest');
    manifest = JSON.parse(dec.decode(decoded));
    if (manifest.paused)
      throw new Error('El estudio pausó este enlace. Podrás usarlo cuando vuelva a activarlo.');
    if (manifest.schema !== 1 || !Array.isArray(manifest.files))
      throw new Error('Esta entrega necesita otra versión del portal.');
    const extra = await fetchPlain('overlay.bin?r=' + Date.now(), 'overlay', true);
    manifest = library.merge(manifest, extra ? JSON.parse(dec.decode(extra)) : null);
    $('#brand').textContent = manifest.brand;
    document.title = manifest.brand + ' · Portal de marca';
    $('#updated').textContent =
      'Actualizado el ' +
      new Intl.DateTimeFormat('es', { dateStyle: 'long', timeStyle: 'short' }).format(
        new Date(manifest.updated)
      ) +
      ' · ' +
      manifest.updates +
      ' actualizaciones';
    for (const name of [''].concat(
      manifest.groups.filter((g) => manifest.files.some((f) => f.group === g))
    )) {
      const btn = el('button', '', name || 'Todo');
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(!name));
      btn.onclick = () => {
        group = name;
        $('#groups')
          .querySelectorAll('button')
          .forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
        render();
      };
      $('#groups').appendChild(btn);
    }
    $('#view').onclick = () => {
      const on = list.classList.toggle('cards');
      $('#view').setAttribute('aria-pressed', String(on));
      $('#view').textContent = on ? 'Ver lista' : 'Ver cuadrícula';
    };
    options('#format', 'format');
    options('#variant', 'variant');
    options('#color', 'color');
    $('#search').oninput = render;
    $('#all').onclick = (e) => action(e.currentTarget, downloadZIP);
    render();
    arrival.hidden = true;
    $('#delivery').hidden = false;
    const requested = new URLSearchParams(location.search).get('archivo');
    if (requested) {
      const f = manifest.files.find((x) => x.path === requested);
      if (f) {
        $('#search').value = f.name;
        render();
      }
    }
    const manual = manifest.files.find(
      (f) => f.format === 'PDF' && (f.kind === 'manual' || /^manuales\//i.test(f.path))
    );
    if (manual) {
      const button = $('#manual'),
        link = $('#manual-read');
      button.hidden = false;
      button.onclick = () =>
        action(button, async () => {
          manualURL = URL.createObjectURL(
            new Blob(await fileParts(manual), { type: 'application/pdf' })
          );
          link.href = manualURL;
          link.hidden = false;
          button.hidden = true;
          link.focus();
          announce('Manual listo para abrir.');
        });
    }
    const images = manifest.files.filter((f) => f.format === 'PNG' && f.bytes < 5000000);
    const pic = images.find((f) => /original|color/i.test(f.color)) || images[0];
    if (pic)
      try {
        previewURL = URL.createObjectURL(new Blob(await fileParts(pic), { type: 'image/png' }));
        $('#art').src = previewURL;
        $('#proof').hidden = false;
      } catch (_) {}
  }
  open().catch((e) => {
    $('#arrival-text').textContent =
      e.name === 'OperationError'
        ? 'La clave no abre esta entrega. Pedile al estudio el enlace completo.'
        : e.message;
  });
  window.addEventListener('pagehide', () => {
    if (previewURL) URL.revokeObjectURL(previewURL);
    if (manualURL) URL.revokeObjectURL(manualURL);
  });
})();
