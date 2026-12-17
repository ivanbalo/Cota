/* Web Bluetooth para la app de iPhone: lo que pide la página se lo pasa a Puente.swift. */
(() => {
  'use strict';
  const nativo = window.webkit?.messageHandlers?.cotaBT; if (!nativo || window.COTA_IOS) return;
  window.COTA_IOS = true;
  const pedir = async (m, a = {}) => { const r = await nativo.postMessage({ m, ...a }); if (r.error) { const e = new Error(r.error.message); e.name = r.error.name; throw e; } return r.ok; };
  const NOMBRES = { heart_rate: 0x180d, heart_rate_measurement: 0x2a37, cycling_power: 0x1818, fitness_machine: 0x1826, battery_service: 0x180f, battery_level: 0x2a19 };
  const largo = u => { const n = typeof u === 'number' ? u : NOMBRES[u]; return n != null ? n.toString(16).padStart(8, '0') + '-0000-1000-8000-00805f9b34fb' : String(u).toLowerCase(); };
  const a64 = b => { const u = b instanceof ArrayBuffer ? new Uint8Array(b) : new Uint8Array(b.buffer, b.byteOffset, b.byteLength); return btoa(String.fromCharCode(...u)); };
  const de64 = t => new DataView(Uint8Array.from(atob(t), c => c.charCodeAt(0)).buffer);
  const aparatos = new Map();

  class Caracteristica extends EventTarget {
    constructor(servicio, uuid, properties) { super(); this.service = servicio; this.uuid = uuid; this.properties = properties; this.value = null; }
    #p(m, a) { return pedir(m, { d: this.service.device.id, s: this.service.uuid, c: this.uuid, ...a }); }
    async startNotifications() { await this.#p('avisar', { si: true }); return this; }
    async stopNotifications() { await this.#p('avisar', { si: false }); return this; }
    async readValue() { return this.value = de64(await this.#p('leer')); }
    async writeValueWithResponse(b) { await this.#p('escribir', { v: a64(b), con: true }); }
    async writeValueWithoutResponse(b) { await this.#p('escribir', { v: a64(b), con: false }); }
    writeValue(b) { return this.writeValueWithResponse(b); }
  }
  class Servicio {
    constructor(device, uuid) { this.device = device; this.uuid = uuid; this.isPrimary = true; this.hechas = new Map(); }
    async getCharacteristic(u) {
      const c = largo(u), p = await pedir('caracteristica', { d: this.device.id, s: this.uuid, c });
      if (!this.hechas.has(c)) this.hechas.set(c, new Caracteristica(this, c, p)); return this.hechas.get(c);
    }
  }
  class Aparato extends EventTarget {
    constructor(id, name) {
      super(); this.id = id; this.name = name; this.servicios = new Map(); const d = this;
      this.gatt = {
        device: d, connected: false,
        async connect() { await pedir('conectar', { d: id }); if (!this.connected) { d.servicios.clear(); this.connected = true; } return this; },
        disconnect() { d.perdido(); pedir('soltar', { d: id }).catch(() => {}); },
        async getPrimaryService(u) { const s = largo(u); await pedir('servicio', { d: id, s }); if (!d.servicios.has(s)) d.servicios.set(s, new Servicio(d, s)); return d.servicios.get(s); }
      };
    }
    perdido() { if (!this.gatt.connected) return; this.gatt.connected = false; this.dispatchEvent(new Event('gattserverdisconnected')); }
  }
  const de = x => { let d = aparatos.get(x.id); if (!d) aparatos.set(x.id, d = new Aparato(x.id, x.name)); return d; };

  Object.defineProperty(window, '__cotaBT', { value: e => {
    const d = aparatos.get(e.d); if (!d) return;
    if (e.t === 'fin') return d.perdido();
    const c = d.servicios.get(e.s)?.hechas.get(e.c); if (c) { c.value = de64(e.v); c.dispatchEvent(new Event('characteristicvaluechanged')); }
  } });
  const bt = {
    getAvailability: async () => true,
    getDevices: async () => (await pedir('conocidos')).map(de),
    requestDevice: async o => de(await pedir('elegir', { o: { acceptAllDevices: !!o.acceptAllDevices, filters: (o.filters || []).map(f => ({ ...f, ...(f.services ? { services: f.services.map(largo) } : {}) })) } }))
  };
  Object.defineProperty(navigator, 'bluetooth', { value: bt, configurable: true });
})();
