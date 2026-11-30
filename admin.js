'use strict';
(() => {
  const $ = (s) => document.querySelector(s),
    L = window.TallerLibrary;
  const session =
    location.hostname === '127.0.0.1' && new URLSearchParams(location.hash.slice(1)).get('s');
  let kit,
    token,
    current,
    key,
    manager,
    base,
    overlay,
    model,
    selectedFile,
    busy = false;
  const note = (t) => {
    $('#status').textContent = t;
  };
  const choice = (select, vals, first) => {
    const old = select.value;
    select.replaceChildren();
    if (first) select.add(new Option(first, ''));
    vals.forEach((v) => select.add(new Option(v, v)));
    if (Array.from(select.options).some((o) => o.value === old)) select.value = old;
  };
  async function run(fn) {
    if (busy) return;
    busy = true;
    document.querySelector('main').setAttribute('aria-busy', 'true');
    try {
      await fn();
    } catch (e) {
      note(e.name === 'OperationError' ? 'La contraseña o clave es incorrecta.' : e.message);
    } finally {
      busy = false;
      document.querySelector('main').removeAttribute('aria-busy');
    }
  }
  function form(id, fn) {
    $(id).onsubmit = (e) => {
      e.preventDefault();
      run(fn);
    };
  }
  const element = (tag, text) => {
    const e = document.createElement(tag);
    e.textContent = text;
    return e;
  };
  function githubPath(rel) {
    return 'https://api.github.com/repos/' + kit.repo + '/contents/' + rel;
  }
  async function file(rel, data, sha) {
    const local = !!session,
      url = local ? '/file?p=' + encodeURIComponent(rel) : githubPath(rel);
    let opts = {
      method: data ? 'PUT' : 'GET',
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: {
        Authorization: 'Bearer ' + (local ? session : token),
        Accept: 'application/vnd.github+json'
      }
    };
    if (data) {
      const b = { content: L.to64(data), message: 'Actualizar biblioteca cifrada', branch: 'main' };
      if (sha) b.sha = sha;
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(b);
    }
    const res = await fetch(url, opts);
    if (res.status === 404 && !data) return null;
    if (!res.ok) {
      const err = new Error(
        res.status === 409 || res.status === 422
          ? 'La biblioteca cambió. Volvé a cargarla.'
          : 'GitHub no pudo completar la operación (' + res.status + ').'
      );
      err.status = res.status;
      throw err;
    }
    let obj = await res.json();
    if (data) return { sha: local ? obj.sha : obj.content.sha };
    if (!local) {
      if (!/^[a-f0-9]{40}$/.test(obj.sha)) throw new Error('Referencia de Git incorrecta.');
      const blob = await fetch(
        'https://api.github.com/repos/' + kit.repo + '/git/blobs/' + obj.sha,
        opts
      );
      if (!blob.ok) throw new Error('No se pudo leer el objeto cifrado.');
      obj = await blob.json();
    }
    return { sha: obj.sha, bytes: L.from64(obj.content) };
  }
  const pathFor = (n) => 'b/' + current.id + '/' + n + '.bin';
  const readJSON = async (name, k = key) => {
    const r = await file(pathFor(name));
    if (!r) return null;
    return {
      sha: r.sha,
      data: JSON.parse(L.decoder.decode(await L.open(k, current.id + '/' + name, r.bytes)))
    };
  };
  const writeJSON = async (name, value, sha) =>
    file(
      pathFor(name),
      await L.seal(key, current.id + '/' + name, L.encoder.encode(JSON.stringify(value))),
      sha
    );
  async function actual(b) {
    if (!b.paused) return b;
    return JSON.parse(
      L.decoder.decode(await L.open(manager, current.id + '/private', L.from64(b.archive)))
    );
  }
  async function change(fn) {
    for (let i = 0; i < 3; i++) {
      const old = await readJSON('overlay'),
        o = old ? old.data : L.empty();
      fn(o);
      o.edits = (o.edits || 0) + 1;
      o.updated = new Date().toISOString();
      try {
        await writeJSON('overlay', o, old && old.sha);
        overlay = o;
        break;
      } catch (e) {
        if (i === 2 || ![409, 422].includes(e.status)) throw e;
      }
    }
    await loadBrand();
  }
  function brands() {
    const term = $('#brand-search').value.toLocaleLowerCase(),
      list = kit.brands.filter((b) =>
        [b.name, b.client].join(' ').toLocaleLowerCase().includes(term)
      );
    const s = $('#brands'),
      old = s.value;
    s.replaceChildren();
    list.forEach((b) => s.add(new Option(b.name + (b.client ? ' · ' + b.client : ''), b.id)));
    if (list.some((b) => b.id === old)) s.value = old;
  }
  function display() {
    const s = $('#items'),
      g = $('#group').value,
      fmt = $('#file-format').value,
      col = $('#file-color').value,
      t = $('#find').value.toLocaleLowerCase();
    s.replaceChildren();
    for (const f of model.files.filter(
      (f) =>
        (!g || f.group === g) &&
        (!fmt || f.format === fmt) &&
        (!col || f.color === col) &&
        [f.name, f.path, f.variant, f.color].join(' ').toLocaleLowerCase().includes(t)
    )) {
      const row = element('div', '');
      row.className = 'file';
      const title = element('div', '');
      title.append(
        element('strong', f.name),
        element('small', [f.group, f.variant, f.color, f.mode].filter(Boolean).join(' · '))
      );
      const btn = element('button', 'Editar');
      btn.onclick = () => {
        selectedFile = f;
        $('#change').hidden = false;
        $('#edit-title').textContent = f.name;
        $('#item-name').value = f.name;
        $('#item-group').value = f.group;
        $('#item-name').focus();
      };
      const actions = element('div', '');
      actions.className = 'primary-actions';
      const download = element('a', 'Descargar');
      const u = new URL($('#preview').href);
      u.searchParams.set('archivo', f.path);
      download.href = u.href;
      download.target = '_blank';
      download.rel = 'noreferrer';
      actions.append(download, btn);
      row.append(element('span', f.format), title, actions);
      if (model.relay)
        window.TallerComments.add(row, { model, key, bid: current.id, file: f.path });
      s.append(row);
    }
    if (!s.childElementCount) s.append(element('p', 'Ningún archivo coincide.'));
  }
  async function loadBrand() {
    const id = $('#brands').value;
    $('#detail').hidden = !id;
    $('#change').hidden = true;
    selectedFile = null;
    if (!id) return;
    current = kit.brands.find((b) => b.id === id);
    key = await L.importKey(current.key);
    manager = await L.importKey(current.manage);
    const rec = await readJSON('manifest');
    if (!rec) {
      $('#detail').hidden = true;
      throw new Error('Esta marca ya no está publicada.');
    }
    base = rec.data;
    const old = await readJSON('overlay');
    overlay = old ? old.data : L.empty();
    model = L.merge(await actual(base), overlay);
    current.name = model.brand;
    current.client = model.client || '';
    brands();
    $('#brand-name').value = model.brand;
    $('#client-name').value = model.client || '';
    const u = new URL(kit.base);
    u.searchParams.set('b', id);
    u.hash = 'k=' + current.key.replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    $('#preview').href = u.href;
    $('#toggle').textContent = base.paused ? 'Reactivar enlace' : 'Pausar enlace';
    $('#stats').textContent =
      'Creada el ' +
      new Date(model.created).toLocaleDateString() +
      ' · Actualizada el ' +
      new Date(model.updated).toLocaleString() +
      ' · ' +
      model.updates +
      ' actualizaciones · ' +
      model.files.length +
      ' archivos';
    choice($('#group'), model.groups, 'Todos');
    choice($('#item-group'), model.groups);
    choice($('#upload-group'), model.groups);
    choice(
      $('#file-format'),
      Array.from(new Set(model.files.map((f) => f.format).filter(Boolean))).sort(),
      'Todos'
    );
    choice(
      $('#file-color'),
      Array.from(new Set(model.files.map((f) => f.color).filter(Boolean))).sort(),
      'Todas'
    );
    $('#endpoint').value = model.relay || '';
    display();
  }
  async function connected(data) {
    if (
      !data ||
      data.schema !== 1 ||
      !Array.isArray(data.brands) ||
      !/^[\w-]+\/[\w.-]+$/.test(data.repo)
    )
      throw new Error('Archivo de estudio incorrecto.');
    kit = data;
    $('#login').hidden = true;
    $('#desk').hidden = false;
    brands();
    await loadBrand();
    note(kit.brands.length ? '' : 'Todavía no hay marcas publicadas.');
  }
  form('#login', async () => {
    const pack = JSON.parse(await $('#kit').files[0].text());
    if (pack.schema !== 'taller-administracion-1') throw new Error('Archivo de acceso incorrecto.');
    const pw = await crypto.subtle.importKey(
      'raw',
      L.encoder.encode($('#password').value),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    const wrapping = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', iterations: 310000, salt: L.from64(pack.salt) },
      pw,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const data = JSON.parse(
      L.decoder.decode(await L.open(wrapping, 'taller/estudio', L.from64(pack.data)))
    );
    token = $('#github').value.trim();
    $('#github').value = '';
    $('#password').value = '';
    await connected(data);
  });
  $('#brand-search').oninput = () =>
    run(async () => {
      brands();
      await loadBrand();
    });
  $('#brands').onchange = () => run(loadBrand);
  for (const id of ['group', 'file-format', 'file-color']) $('#' + id).onchange = display;
  $('#find').oninput = display;
  $('#view').onclick = () => {
    const on = $('#items').classList.toggle('cards');
    $('#view').textContent = on ? 'Ver lista' : 'Ver cuadrícula';
  };
  $('#copy').onclick = () =>
    run(async () => {
      await navigator.clipboard.writeText($('#preview').href);
      note('Enlace copiado.');
    });
  $('#toggle').onclick = () =>
    run(async () => {
      const record = await readJSON('manifest');
      let next;
      if (record.data.paused) next = await actual(record.data);
      else
        next = {
          schema: 1,
          paused: true,
          publication: record.data.publication || null,
          archive: L.to64(
            await L.seal(
              manager,
              current.id + '/private',
              L.encoder.encode(JSON.stringify(record.data))
            )
          )
        };
      await writeJSON('manifest', next, record.sha);
      await loadBrand();
      note('Cambio guardado. GitHub Pages actualizará el enlace público.');
    });
  form('#identity', async () => {
    const brand = L.safeName($('#brand-name').value),
      client = $('#client-name').value.trim();
    await change((o) => {
      o.brand = brand;
      o.client = client;
    });
    note('Datos guardados.');
  });
  form('#new-group', async () => {
    const name = L.safeName($('#group-name').value);
    await change((o) => {
      if (!o.groups.includes(name)) o.groups.push(name);
    });
    $('#group-name').value = '';
    note('Grupo guardado.');
  });
  $('#close-edit').onclick = () => {
    $('#change').hidden = true;
  };
  form('#change', async () => {
    const f = selectedFile,
      name = L.safeName($('#item-name').value),
      group = $('#item-group').value;
    const dest = f.path.slice(0, f.path.lastIndexOf('/') + 1) + name;
    if (
      model.files.some(
        (x) => x.path !== f.path && (x.downloadPath || x.path).toLowerCase() === dest.toLowerCase()
      )
    )
      throw new Error('Ya hay un archivo con ese nombre.');
    await change((o) => {
      o.changes[f.path] = { name, group };
    });
    note('Archivo actualizado.');
  });
  $('#delete').onclick = () =>
    run(async () => {
      const f = selectedFile;
      if (!window.confirm('¿Quitar ' + f.name + ' de esta biblioteca?')) return;
      await change((o) => {
        o.changes[f.path] = { hidden: true };
      });
      note('Archivo retirado de la biblioteca.');
    });
  async function upload(files) {
    if (!files.length) throw new Error('Elegí al menos un archivo.');
    const group = $('#upload-group').value;
    const extras = [];
    for (const f of files) {
      const name = L.safeName(f.name);
      if (f.size > 100 * 1024 * 1024)
        throw new Error('El límite por archivo adicional es 100 MiB.');
      const rec = {
        name,
        path: 'Recursos/' + crypto.randomUUID() + '/' + name,
        format: (name.split('.').pop() || '').toUpperCase(),
        group,
        kind: 'recurso',
        bytes: f.size,
        chunks: [],
        extra: true
      };
      for (let at = 0; at < f.size; at += 256 * 1024) {
        const part = new Uint8Array(await f.slice(at, at + 256 * 1024).arrayBuffer()),
          digest = await crypto.subtle.digest(
            'SHA-256',
            crypto.getRandomValues(new Uint8Array(32))
          );
        const id = Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join(
          ''
        );
        await file(pathFor('e/' + id), await L.seal(key, current.id + '/' + id, part));
        rec.chunks.push(id);
      }
      extras.push(rec);
    }
    await change((o) => {
      o.extras = o.extras.concat(extras);
    });
    $('#upload-files').value = '';
    note(extras.length + ' archivos agregados.');
  }
  form('#uploads', () => upload(Array.from($('#upload-files').files)));
  $('#drop').ondragover = (e) => e.preventDefault();
  $('#drop').ondrop = (e) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files);
    run(() => upload(files));
  };
  form('#relay', async () => {
    const url = window.TallerComments.service($('#endpoint').value);
    const res = await fetch(url + '/v1/channel', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + $('#relaypass').value }
    });
    $('#relaypass').value = '';
    if (!res.ok) throw new Error('El servicio no autorizó la conexión.');
    const { channel } = await res.json();
    await change((o) => {
      o.relay = url;
      o.channel = channel;
    });
    note('Comentarios conectados.');
  });
  if (session) {
    history.replaceState(null, '', location.pathname);
    run(async () => {
      const r = await fetch('/session', { headers: { Authorization: 'Bearer ' + session } });
      if (!r.ok) throw new Error('Sesión vencida. Abrí la administración desde Illustrator.');
      await connected(await r.json());
    });
  }
})();
