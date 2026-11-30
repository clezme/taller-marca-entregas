/* Shared client/admin interpretation of version 1 and later encrypted deliveries. */
'use strict';
window.TallerLibrary = (() => {
  const encoder = new TextEncoder(),
    decoder = new TextDecoder();
  function to64(bytes) {
    let text = '';
    for (let i = 0; i < bytes.length; i += 8192)
      text += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(text);
  }
  function from64(s) {
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  }
  function importKey(s) {
    return crypto.subtle.importKey('raw', from64(s), 'AES-GCM', false, ['encrypt', 'decrypt']);
  }
  async function seal(key, aad, bytes) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: encoder.encode(aad) },
        key,
        bytes
      )
    );
    const result = new Uint8Array(12 + ct.length);
    result.set(iv);
    result.set(ct, 12);
    return result;
  }
  async function open(key, aad, bytes) {
    return new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: encoder.encode(aad) },
        key,
        bytes.subarray(12)
      )
    );
  }
  function section(f) {
    if (f.group) return f.group;
    if (f.kind === 'logo' || /^logos\//i.test(f.path)) return 'Logos';
    if (f.kind === 'manual' || /^(manuales|guidelines)\//i.test(f.path)) return 'Manual de marca';
    if (/paleta|color|palette/i.test(f.kind) || /^(color|paleta)/i.test(f.path)) return 'Colores';
    if (/font|fuente|tipograf/i.test(f.kind) || /^(fuente|font|tipo)/i.test(f.path))
      return 'Fuentes';
    return 'Recursos';
  }
  function empty() {
    return { schema: 1, groups: [], changes: {}, extras: [], edits: 0 };
  }
  function merge(base, overlay) {
    const o = overlay || empty(),
      files = [];
    for (const f of base.files.concat(o.extras || [])) {
      const k = Object.prototype.hasOwnProperty.call(o.changes || {}, f.path)
        ? o.changes[f.path]
        : {};
      if (k.hidden) continue;
      const item = Object.assign({}, f, { name: k.name || f.name, group: k.group || section(f) });
      if (k.name) item.downloadPath = f.path.slice(0, f.path.lastIndexOf('/') + 1) + k.name;
      files.push(item);
    }
    const groups = Array.from(
      new Set(
        ['Manual de marca', 'Logos', 'Colores', 'Fuentes', 'Recursos'].concat(
          o.groups || [],
          files.map((f) => f.group)
        )
      )
    );
    return Object.assign({}, base, {
      brand: o.brand || base.brand,
      client: typeof o.client === 'string' ? o.client : base.client,
      files,
      groups,
      updated: [o.updated || '', base.updated].sort().pop(),
      created: base.created || base.updated,
      updates: (base.updates || 1) + (o.edits || 0),
      relay: o.relay || '',
      channel: o.channel || ''
    });
  }
  function safeName(name) {
    const text = String(name || '').trim();
    if (!text || text.length > 160 || /[\\/:*?"<>|\u0000-\u001f]/.test(text) || /^\.+$/.test(text))
      throw new Error('Ingresá un nombre válido sin separadores de carpetas.');
    return text;
  }
  return { to64, from64, importKey, seal, open, encoder, decoder, section, empty, merge, safeName };
})();
