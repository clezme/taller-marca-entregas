'use strict';
window.TallerComments = (() => {
  const L = window.TallerLibrary;
  const node = (t, text) => {
    const e = document.createElement(t);
    e.textContent = text || '';
    return e;
  };
  function service(input) {
    const u = new URL(input);
    if (
      u.username ||
      u.password ||
      (u.protocol !== 'https:' && !(u.protocol === 'http:' && u.hostname === '127.0.0.1'))
    )
      throw new Error('Usá un servicio HTTPS o la prueba local en 127.0.0.1.');
    return u.origin + u.pathname.replace(/\/$/, '');
  }
  function add(parent, { model, key, bid, file }) {
    const detail = node('details'),
      head = node('summary', 'Comentarios'),
      entries = node('div'),
      form = node('form'),
      feedback = node('p');
    detail.className = 'conversation';
    detail.append(head, entries, form, feedback);
    parent.append(detail);
    const author = node('input'),
      body = node('textarea'),
      submit = node('button', 'Enviar comentario'),
      reply = node('span'),
      cancel = node('button', 'Cancelar respuesta');
    author.maxLength = 64;
    author.required = true;
    body.maxLength = 3000;
    body.required = true;
    body.rows = 2;
    cancel.type = 'button';
    cancel.hidden = true;
    for (const [label, control] of [
      ['Tu nombre', author],
      ['Comentario', body]
    ]) {
      const l = node('label', label);
      l.append(control);
      form.append(l);
    }
    form.append(reply, cancel, submit);
    let parentId = '',
      endpoint;
    function stopReply() {
      parentId = '';
      reply.textContent = '';
      cancel.hidden = true;
    }
    cancel.onclick = stopReply;
    async function url() {
      if (!endpoint) {
        const hash = new Uint8Array(
          await crypto.subtle.digest('SHA-256', L.encoder.encode(bid + '/' + file))
        );
        endpoint =
          service(model.relay) +
          '/v1/comments/' +
          Array.from(hash, (x) => x.toString(16).padStart(2, '0')).join('');
      }
      return endpoint;
    }
    async function sync() {
      const resp = await fetch(await url(), {
        cache: 'no-store',
        headers: { Authorization: 'Bearer ' + model.channel }
      });
      if (!resp.ok) throw new Error('El servicio de comentarios no está disponible.');
      const list = await resp.json();
      entries.replaceChildren();
      for (const row of list) {
        const m = JSON.parse(
          L.decoder.decode(await L.open(key, bid + '/comment/' + file, L.from64(row.cipher)))
        );
        const post = node('article');
        if (m.reply) post.dataset.reply = 'true';
        post.append(
          node('strong', m.author),
          node('small', ' · ' + new Date(row.time).toLocaleString()),
          node('p', m.text)
        );
        if (m.reply) {
          const parent = list.find((x) => x.id === m.reply);
          post.title = parent ? 'Respuesta al comentario anterior' : '';
        }
        const b = node('button', 'Responder');
        b.type = 'button';
        b.onclick = () => {
          parentId = row.id;
          reply.textContent = 'Respuesta a ' + m.author;
          cancel.hidden = false;
          body.focus();
        };
        post.append(b);
        entries.append(post);
      }
      feedback.textContent = list.length ? '' : 'Todavía no hay comentarios.';
    }
    detail.ontoggle = () => {
      if (detail.open) sync().catch((e) => (feedback.textContent = e.message));
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      submit.disabled = true;
      try {
        const m = { author: author.value.trim(), text: body.value.trim(), reply: parentId };
        if (!m.author || !m.text) throw new Error('Completá nombre y comentario.');
        const cipher = L.to64(
          await L.seal(key, bid + '/comment/' + file, L.encoder.encode(JSON.stringify(m)))
        );
        const resp = await fetch(await url(), {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + model.channel, 'Content-Type': 'application/json' },
          body: JSON.stringify({ cipher })
        });
        if (!resp.ok) throw new Error('No se pudo guardar el comentario.');
        body.value = '';
        stopReply();
        await sync();
      } catch (err) {
        feedback.textContent = err.message;
      } finally {
        submit.disabled = false;
      }
    };
  }
  return { service, add };
})();
