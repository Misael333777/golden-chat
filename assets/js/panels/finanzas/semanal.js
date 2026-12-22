// Admin Finanzas → Cuentas por pagar → Sueldos → "Cobran por semana" (05/12). Para Clari, Rocío y quien cobre los sábados.
// - La semana va de DOMINGO a SÁBADO (aunque cruce de mes) y se paga el sábado.
// - Por semana se cargan: días trabajados y horas extra, y lo que se llevó (se descuenta a precio minorista salvo que se elija mayorista).
// - A pagar = días × sueldo por día + horas extra × (sueldo por día / 8) − lo que se llevó.
// - 06/12: como el sueldo del mes. "Liquidar semana" deja el sueldo a pagar en Cuentas por pagar y se paga desde ahí
//   (en partes, de distintas cuentas y días). "Rehacer liquidación" la deshace si todavía no tiene pagos.
// - 19/12 (pedido de la usuaria: "a todos los empleados le tiene que aparecer lo mismo"): igual que el sueldo del mes:
//   Adelanto, Descuento, Anular, tipos de jornada (4 hs / reparto) y traslado de pan si tiene esas tarifas,
//   cambiar a precio mayorista/minorista lo que se lleva, e Imprimir el recibo.
// Estos empleados NO aparecen en "Sueldos del mes". El backend (GOLDEN - Sueldos Semanal PROD) valida y calcula todo.
import * as ops from '../../ops.js';
import { el, montar, aviso, modal, confirmar, conBloqueo, toast } from '../../ui.js';
import { numero } from './comun.js';

const TIPO = 'admin_finanzas';
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const hoyART = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const money = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 });
const pesos = (v) => (typeof v === 'number' && Number.isFinite(v) ? money.format(v) : '—');
const fnum = (v) => (typeof v === 'number' && Number.isFinite(v) ? String(Math.round(v * 100) / 100).replace('.', ',') : '0');
const ddmm = (f) => (FECHA_RE.test(f || '') ? f.slice(8, 10) + '/' + f.slice(5, 7) : '—');
const sumarDias = (f, k) => new Date(Date.parse(f + 'T00:00:00Z') + k * 86400e3).toISOString().slice(0, 10);
const leerNum = (v) => { const t = String(v == null ? '' : v).trim(); if (t === '') return 0; const n = Number(t.replace(',', '.')); return Number.isFinite(n) ? n : NaN; };
const errorDe = (r) => aviso('error', (r && r.mensaje) || 'No se pudo completar.', r && r.codigo);
const precioDe = (p, lista) => (p ? (lista === 'mayorista' ? p.precio_mayorista : p.precio_minorista) : null);

// alCargar(ids): avisa qué empleados cobran por semana (para sacarlos de "Sueldos del mes").
export function vistaSemanal(ctx, cont, alCargar) {
  let desde = null; // domingo de la semana que se mira (null = la de hoy)
  let datos = null;
  const avisos = el('div', { class: 'stack', id: 'ss-aviso' });
  const cuerpo = el('div', { class: 'stack', id: 'ss-cuerpo' });
  const bAnt = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', id: 'ss-ant', 'aria-label': 'Semana anterior' }, '‹ Anterior');
  const bSig = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', id: 'ss-sig', 'aria-label': 'Semana siguiente' }, 'Siguiente ›');
  const titulo = el('strong', { id: 'ss-semana', text: '…' });
  montar(cont,
    el('div', { class: 'card stack', id: 'ss-card' },
      el('div', { class: 'card-head' }, el('h2', { text: 'Cobran por semana' })),
      el('p', { class: 'muted small', text: 'La semana va de domingo a sábado. Cargá los días y horas extra, lo que se llevó, los adelantos y los descuentos, y tocá "Liquidar semana": queda como sueldo a pagar (botón Pagar), igual que los del mes. Se puede pagar en partes.' }),
      el('div', { class: 'row' }, bAnt, el('span', { class: 'spacer' }), titulo, el('span', { class: 'spacer' }), bSig)),
    avisos, cuerpo);
  bAnt.addEventListener('click', () => { if (datos) { desde = sumarDias(datos.semana.desde, -7); cargar(); } });
  bSig.addEventListener('click', () => { if (datos && !datos.semana.actual) { desde = sumarDias(datos.semana.desde, 7); cargar(); } });

  async function cargar() {
    montar(avisos);
    montar(cuerpo, el('div', { class: 'skeleton' }));
    const res = await ctx.pedir(TIPO, 'semanal_ver', desde ? { semana_desde: desde } : {});
    if (res.falla) return montar(cuerpo, aviso('error', 'No pudimos conectar. Probá de nuevo.'));
    if (ctx.revisarFinSesion(res.r)) return;
    if (!res.r.success) return montar(cuerpo, errorDe(res.r));
    datos = res.r.datos;
    if (alCargar) { try { alCargar(datos.semanales_ids || []); } catch (e) { /* nada */ } alCargar = null; }
    pintar();
  }

  function pintar() {
    const d = datos;
    titulo.textContent = 'Domingo ' + ddmm(d.semana.desde) + ' al sábado ' + ddmm(d.semana.hasta) + (d.semana.actual ? ' (esta semana)' : '');
    bSig.disabled = !!d.semana.actual;
    const lista = d.empleados || [];
    const sumar = agregarEmpleado();
    if (!lista.length) return montar(cuerpo, aviso('info', 'Todavía no hay empleados que cobren por semana. Elegí uno abajo.'), sumar);
    montar(cuerpo,
      el('div', { class: 'card row', id: 'ss-resumen' }, el('span', { text: 'Falta pagar (semana): ' }), el('span', { class: 'spacer' }), el('strong', { id: 'ss-total', text: pesos(d.total_a_pagar) })),
      lista.map(tarjeta), sumar);
  }

  // Pasar a "cobra por semana" a un empleado que hoy cobra por mes.
  function agregarEmpleado() {
    const otros = datos.otros_empleados || [];
    if (!otros.length) return null;
    const s = el('select', { class: 'select', id: 'ss-agregar', 'aria-label': 'Empleado' }, el('option', { value: '', text: 'Elegí el empleado' }), otros.map(o => el('option', { value: o.empleado_id, text: o.nombre })));
    const b = el('button', { type: 'button', class: 'btn btn-ghost', id: 'ss-agregar-ok' }, 'Pasar a cobro por semana');
    const zona = el('div');
    b.addEventListener('click', conBloqueo(b, async () => {
      montar(zona);
      if (!s.value) return montar(zona, aviso('error', 'Elegí el empleado.'));
      const nombre = s.options[s.selectedIndex].text;
      if (!(await confirmar('Cobra por semana', nombre + ' va a cobrar por semana (de domingo a sábado) y deja de aparecer en "Sueldos del mes". Su sueldo tiene que estar cargado por día. ¿Confirmás?', 'Confirmar'))) return;
      const r = await enviar('semanal_config', { empleado_id: s.value, semanal: true }, zona);
      if (r) { toast(r.mensaje || 'Listo.'); cargar(); }
    }, 'Guardando…'));
    return el('div', { class: 'card stack', id: 'ss-agregar-card' }, el('p', { class: 'muted small', text: '¿Alguien más cobra por semana?' }), el('div', { class: 'row' }, s, b), zona);
  }

  function tarjeta(e) {
    const pagada = e.estado === 'pagada', liquidada = e.estado === 'liquidada', cerrada = pagada || liquidada;
    const lq = e.liquidacion || {};
    const jornadas = !!(e.tarifa && e.tarifa.tipo === 'jornadas');
    const j = e.jornadas || {};
    const linkPagar = (txt, cls, id) => lq.deuda_id && /^DEU-[0-9A-F]{16}$/.test(lq.deuda_id) ? el('a', { class: 'btn btn-sm ' + cls, href: '#/finanzas/pagar/deuda/' + lq.deuda_id, 'data-emp': e.empleado_id, id }, txt) : null;
    const b = (txt, cls, fn, id) => { const x = el('button', { type: 'button', class: 'btn btn-sm ' + cls, 'data-emp': e.empleado_id, id }, txt); x.addEventListener('click', fn); return x; };
    const tarifa = !e.tarifa ? 'Sin sueldo por día' : jornadas
      ? e.tarifa.tarifas.map(x => x.etiqueta + ' ' + pesos(x.importe)).join(' · ') + (e.tarifa.hora_extra ? ' · hora extra ' + pesos(e.tarifa.hora_extra) : '')
      : pesos(e.tarifa.importe) + ' por día · hora extra ' + pesos(e.tarifa.hora_extra);
    const trasladoTxt = e.traslado ? ' · traslado pan ' + pesos(e.traslado) + ' por día' : '';
    const resumen = jornadas
      ? ['normal ' + fnum(e.dias), '4 hs ' + fnum(j.cuatro_horas), 'reparto ' + fnum(j.reparto)].join(' · ') + ' · ' + fnum(e.horas_extra) + ' h extra'
      : fnum(e.dias) + ' días · ' + fnum(e.horas_extra) + ' h extra';
    // 22/12: días a otro sueldo (ej. 1 día a $40.000).
    const resumenOtros = (j.otros || []).map(o => ' · ' + (o.dias ? fnum(o.dias) + ' días' : '') + (o.horas ? (o.dias ? ' y ' : '') + fnum(o.horas) + ' h extra' : '') + ' a ' + pesos(o.precio)).join('');
    const fila = (a, imp, quitar) => el('div', { class: 'row small' }, el('span', { text: a }), el('span', { class: 'spacer' }), el('span', { text: imp }), quitar);
    const botonX = (fn, txt) => (cerrada ? null : (() => { const x = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'aria-label': txt || 'Quitar' }, txt || '✕'); x.addEventListener('click', fn); return x; })());
    const acciones = pagada ? [linkPagar('Ver pagos', 'btn-ghost', 'ss-ver-' + e.empleado_id), b('Imprimir', 'btn-ghost', () => imprimir(e, datos.semana), 'ss-imp-' + e.empleado_id)]
      : liquidada ? [linkPagar('Pagar', 'btn-gold', 'ss-pagar-' + e.empleado_id), b('Imprimir', 'btn-ghost', () => imprimir(e, datos.semana), 'ss-imp-' + e.empleado_id), b('Rehacer liquidación', 'btn-ghost', () => abrirRehacer(e), 'ss-rehacer-' + e.empleado_id)]
      : [b('Días y horas', 'btn-primary', () => abrirDias(e), 'ss-dias-' + e.empleado_id), b('Se llevó', 'btn-ghost', () => abrirMercaderia(e), 'ss-merc-' + e.empleado_id),
        b('Adelanto', 'btn-ghost', () => abrirAdelanto(e), 'ss-adel-' + e.empleado_id), b('Descuento', 'btn-ghost', () => abrirDescuento(e), 'ss-desc-' + e.empleado_id),
        b('Liquidar semana', 'btn-gold', () => abrirLiquidar(e), 'ss-liquidar-' + e.empleado_id)];
    return el('div', { class: 'card stack ss-emp', 'data-emp': e.empleado_id, 'data-estado': e.estado },
      el('div', { class: 'card-head' }, el('h3', { text: e.nombre }), el('span', { class: 'spacer' }),
        pagada ? el('span', { class: 'chip ok', text: 'Pagada' }) : liquidada ? el('span', { class: 'chip warn', text: lq.pagado ? 'Falta pagar ' + pesos(lq.falta) : 'Liquidada · sin pagar' }) : el('span', { class: 'chip', text: 'Sin liquidar' })),
      el('p', { class: 'muted small', text: tarifa + trasladoTxt }),
      // 19/12: igual que en el mes, se elige a qué precio se descuenta lo que se lleva.
      el('div', { class: 'row small' }, el('span', { class: 'muted', text: 'Lo que se lleva se descuenta a precio ' + e.lista_mercaderia }), el('span', { class: 'spacer' }),
        b(e.lista_mercaderia === 'mayorista' ? 'Pasar a minorista' : 'Pasar a mayorista', 'btn-ghost', () => cambiarLista(e), 'ss-lista-' + e.empleado_id)),
      el('p', { class: 'small', text: 'Semana: ' + resumen + resumenOtros + (e.traslado ? ' · traslado pan ' + fnum(j.traslado) + ' días' : '') }),
      !e.tarifa ? el('div', { class: 'row small' }, el('span', { class: 'chip warn', text: 'Falta cargar el sueldo por día' }), el('a', { class: 'btn btn-gold btn-sm', href: '#/finanzas/pagar/empleado/' + e.empleado_id, 'data-emp': e.empleado_id }, 'Cargar sueldo')) : null,
      (e.lineas || []).map(l => fila(l.concepto + ' ' + fnum(l.cantidad) + ' × ' + pesos(l.unitario), pesos(l.importe))),
      (e.mercaderia || []).map(m => fila('Se llevó ' + ddmm(m.fecha) + ': ' + fnum(m.cantidad) + ' ' + m.producto + ' (' + m.lista + ')', '− ' + pesos(m.importe), botonX(() => quitarMerc(e, m)))),
      (e.descuentos || []).map(x => fila('Descuento ' + ddmm(x.fecha) + ': ' + x.motivo, '− ' + pesos(x.importe), botonX(() => anular(e, x.item_id, 'Descuento ' + ddmm(x.fecha) + ' de ' + pesos(x.importe)), 'Anular'))),
      (e.adelantos || []).map(x => fila('Adelanto ' + ddmm(x.fecha) + ' (' + (x.cuenta || '—') + ')', '− ' + pesos(x.importe), botonX(() => anular(e, x.item_id, 'Adelanto ' + ddmm(x.fecha) + ' de ' + pesos(x.importe) + ' (la plata vuelve a la cuenta)'), 'Anular'))),
      el('div', { class: 'row' }, el('strong', { text: 'A pagar' }), el('span', { class: 'spacer' }), el('strong', { class: 'ss-apagar', text: pesos(e.a_pagar) })),
      liquidada && lq.pagado ? el('p', { class: 'muted small', text: 'Pagado ' + pesos(lq.pagado) + (e.adelantos_total ? ' (incluye adelantos)' : '') + ' · falta ' + pesos(lq.falta) + '.' }) : null,
      liquidada && !lq.pagado ? el('p', { class: 'muted small', text: 'Liquidada: se paga con el botón Pagar (Cuentas por pagar), en una o varias veces y de las cuentas que quieras.' }) : null,
      (e.avisos || []).length ? aviso('info', e.avisos.join(' ')) : null,
      el('div', { class: 'row' }, acciones,
        cerrada ? null : el('span', { class: 'spacer' }), cerrada ? null : b('Pasar a cobro por mes', 'btn-ghost', () => pasarAMes(e), 'ss-mes-' + e.empleado_id)));
  }

  async function enviar(accion, campos, zona, alOk) {
    const res = await ops.ejecutar(ctx.base(TIPO), accion, campos);
    if (res.sinConfirmar) { montar(zona, aviso('error', 'No pudimos confirmar si se guardó. Volvé a tocar el botón: no se duplica.')); return null; }
    if (ctx.revisarFinSesion(res.r)) return null;
    if (!res.r.success) { montar(zona, errorDe(res.r)); return null; }
    if (alOk) alOk(res.r);
    return res.r;
  }
  const terminar = (m, r) => { m.cerrar(); toast(r.mensaje || 'Listo.'); cargar(); };
  const sem = () => datos.semana.desde;

  // 22/12: sin tope de 7 días (quien cobra por quincena carga todos sus días en la semana que cobra) y con renglones
  // "días × otro sueldo" con sus horas extra (ese sueldo ÷ 8). El total se ve mientras se carga.
  function abrirDias(e) {
    // 19/12: si tiene tarifas por jornada (normal / 4 hs / reparto) o de traslado de pan, se cargan como en el mes.
    const jornadas = !!(e.tarifa && e.tarifa.tipo === 'jornadas');
    const diario = e.tarifa && !jornadas ? e.tarifa.importe : null;
    const j = e.jornadas || {};
    const inp = (id, v, ph) => el('input', { class: 'input input-num', id, type: 'text', inputmode: 'decimal', value: v ? fnum(v) : '', placeholder: ph || '' });
    const campo = (id, txt, i) => el('div', { class: 'field' }, el('label', { for: id, text: txt }), i);
    const f = { d: inp('ss-d', e.dias), h: inp('ss-h', e.horas_extra) };
    if (jornadas) { f.d4 = inp('ss-d4', j.cuatro_horas); f.dr = inp('ss-dr', j.reparto); }
    if (e.traslado) f.dt = inp('ss-dt', j.traslado);
    const otros = [];
    const listaOtros = el('div', { class: 'stack', id: 'ss-otros' });
    const total = el('p', { class: 'small', id: 'ss-d-total' });
    const n0 = (x) => { const v = leerNum(x); return Number.isFinite(v) ? v : 0; };
    const calc = () => {
      let t = 0;
      if (diario !== null) t += Math.round(n0(f.d.value) * diario) + Math.round(n0(f.h.value) * diario / 8);
      if (e.traslado && f.dt) t += Math.round(n0(f.dt.value) * e.traslado);
      for (const o of otros) { const pr = numero(o.precio.value); if (pr > 0) { t += Math.round(n0(o.dias.value) * pr) + Math.round(n0(o.horas.value) * pr / 8); o.hora.textContent = 'Cada hora extra de estos días: ' + pesos(Math.round(pr / 8)); } else o.hora.textContent = ''; }
      total.textContent = jornadas ? '' : 'Total trabajado: ' + pesos(t);
    };
    const agregarOtro = (v) => {
      const n = otros.length + 1;
      const o = { dias: inp('ss-o-dias-' + n, v && v.dias, 'Días'), precio: inp('ss-o-precio-' + n, v && v.precio, 'Sueldo por día $'), horas: inp('ss-o-horas-' + n, v && v.horas, 'Horas extra'), hora: el('span', { class: 'muted small' }) };
      o.dias.setAttribute('aria-label', 'Días ' + n); o.precio.setAttribute('aria-label', 'Sueldo por día ' + n); o.horas.setAttribute('aria-label', 'Horas extra ' + n);
      const quitar = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'aria-label': 'Quitar' }, 'Quitar');
      o.nodo = el('div', { class: 'card stack ss-o-fila' }, el('div', { class: 'row' }, el('strong', { text: 'Días a otro sueldo' }), el('span', { class: 'spacer' }), quitar),
        el('div', { class: 'form-grid' }, campo('ss-o-dias-' + n, 'Días', o.dias), campo('ss-o-precio-' + n, 'Sueldo por día ($)', o.precio), campo('ss-o-horas-' + n, 'Horas extra de esos días', o.horas)), o.hora);
      quitar.addEventListener('click', () => { otros.splice(otros.indexOf(o), 1); o.nodo.remove(); calc(); });
      [o.dias, o.precio, o.horas].forEach(i => i.addEventListener('input', calc));
      otros.push(o); listaOtros.appendChild(o.nodo); if (!v) o.dias.focus();
      calc();
    };
    (j.otros || []).forEach(v => agregarOtro(v));
    const bOtro = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', id: 'ss-o-mas' }, '+ Días a otro sueldo');
    bOtro.addEventListener('click', () => agregarOtro(null));
    Object.values(f).forEach(i => i.addEventListener('input', calc));
    const zona = el('div', { class: 'stack' });
    const bOk = el('button', { type: 'button', class: 'btn btn-primary', id: 'ss-dias-guardar' }, 'Guardar');
    const m = modal('Días y horas — ' + e.nombre, el('div', { class: 'stack' },
      el('p', { class: 'muted small', text: 'Semana del domingo ' + ddmm(datos.semana.desde) + ' al sábado ' + ddmm(datos.semana.hasta) + '. Se puede poner medio día (0,5). Si cobra por quincena, poné todos los días de la quincena. Si algunos días cobró otro sueldo, tocá "+ Días a otro sueldo": la hora extra de esos días se calcula con ese sueldo (÷ 8).' }),
      el('div', { class: 'form-grid' },
        campo('ss-d', jornadas ? 'Días de jornada normal' : 'Días trabajados' + (diario !== null ? ' a ' + pesos(diario) : ''), f.d),
        jornadas ? campo('ss-d4', 'Días de 4 horas', f.d4) : null,
        jornadas ? campo('ss-dr', 'Días de 8 hs con reparto', f.dr) : null,
        campo('ss-h', 'Horas extra' + (diario !== null ? ' de esos días (' + pesos(Math.round(diario / 8)) + ' c/u)' : ''), f.h),
        e.traslado ? campo('ss-dt', 'Traslado pan (' + pesos(e.traslado) + ' c/u)', f.dt) : null),
      listaOtros, bOtro, total, bOk, zona));
    calc();
    bOk.addEventListener('click', conBloqueo(bOk, async () => {
      montar(zona);
      const v = Object.fromEntries(Object.entries(f).map(([k, i]) => [k, leerNum(i.value)]));
      const dias = ['d', 'd4', 'dr', 'dt'].filter(k => k in v);
      if (dias.some(k => !Number.isFinite(v[k]) || v[k] < 0 || v[k] > 31)) return montar(zona, aviso('error', 'Revisá los días.'));
      if (dias.some(k => Math.round(v[k] * 2) !== v[k] * 2)) return montar(zona, aviso('error', 'Los días van enteros o con medio día (0,5).'));
      if (!Number.isFinite(v.h) || v.h < 0) return montar(zona, aviso('error', 'Revisá las horas extra.'));
      const ot = [];
      for (const o of otros) {
        const d = n0(o.dias.value), h = n0(o.horas.value), pr = numero(o.precio.value);
        if (d < 0 || h < 0 || Math.round(d * 2) !== d * 2) return montar(zona, aviso('error', 'Revisá los días y horas de los otros sueldos.'));
        if (!d && !h) continue;
        if (!(pr > 0)) return montar(zona, aviso('error', 'Poné el sueldo por día en cada renglón de "otro sueldo".'));
        ot.push({ dias: d, precio: pr, horas: Math.round(h * 100) / 100 });
      }
      const campos = { empleado_id: e.empleado_id, semana_desde: sem(), dias: v.d, horas_extra: Math.round(v.h * 100) / 100 };
      // 22/12: se manda jornadas siempre (con otros vacío borra los renglones que hubiera).
      campos.jornadas = { cuatro_horas: v.d4 || 0, reparto: v.dr || 0, traslado: v.dt || 0, otros: ot };
      await enviar('semanal_guardar', campos, zona, (r) => terminar(m, r));
    }, 'Guardando…'));
    f.d.focus();
  }

  function abrirMercaderia(e) {
    const lis = e.lista_mercaderia === 'mayorista' ? 'mayorista' : 'minorista';
    const prods = (datos.productos || []).filter(p => typeof p.precio_minorista === 'number' || typeof p.precio_mayorista === 'number');
    const opciones = () => [el('option', { value: '', text: 'Elegí el producto' })].concat(prods.map(p => el('option', { value: String(p.producto_id), text: p.nombre + (p.unidad && p.unidad !== '1' ? ' (' + p.unidad + ')' : '') })));
    const precioFila = (f) => precioDe(prods.find(x => String(x.producto_id) === f.sel.value), f.lis.value);
    const filas = [];
    const lista = el('div', { class: 'stack', id: 'ss-m-lista' });
    const total = el('p', { class: 'small', id: 'ss-m-total' });
    const calc = () => {
      let t = 0;
      for (const f of filas) {
        const pu = precioFila(f), c = leerNum(f.cant.value);
        f.precio.textContent = f.sel.value ? (typeof pu === 'number' ? pesos(pu) + ' c/u' : 'sin precio ' + f.lis.value) : '';
        if (typeof pu === 'number' && c > 0) t += Math.round(pu * c * 100);
      }
      total.textContent = t ? 'Se descuenta en total: ' + pesos(t / 100) : '';
    };
    const agregarFila = () => {
      const n = filas.length + 1;
      const f = { sel: el('select', { class: 'select', id: 'ss-m-prod-' + n, 'aria-label': 'Producto ' + n }, opciones()),
        cant: el('input', { class: 'input input-num', id: 'ss-m-cant-' + n, type: 'text', inputmode: 'decimal', placeholder: 'Cantidad', 'aria-label': 'Cantidad ' + n }),
        lis: el('select', { class: 'select', id: 'ss-m-lista-' + n, 'aria-label': 'Precio ' + n }, el('option', { value: 'minorista', text: 'Minorista' }), el('option', { value: 'mayorista', text: 'Mayorista' })),
        precio: el('span', { class: 'muted small' }) };
      f.lis.value = lis;
      const quitar = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'aria-label': 'Quitar' }, 'Quitar');
      f.nodo = el('div', { class: 'row sl-m-fila' }, f.sel, f.cant, f.lis, f.precio, quitar);
      quitar.addEventListener('click', () => { if (filas.length === 1) return; filas.splice(filas.indexOf(f), 1); f.nodo.remove(); calc(); });
      f.sel.addEventListener('change', calc); f.cant.addEventListener('input', calc); f.lis.addEventListener('change', calc);
      filas.push(f); lista.appendChild(f.nodo); f.sel.focus();
    };
    const bMas = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', id: 'ss-m-mas' }, '+ Agregar otro producto');
    bMas.addEventListener('click', agregarFila);
    const hasta = datos.semana.hasta < hoyART() ? datos.semana.hasta : hoyART();
    const iFecha = el('input', { class: 'input', id: 'ss-m-fecha', type: 'date', value: hasta, min: datos.semana.desde, max: hasta });
    const iNota = el('input', { class: 'input', id: 'ss-m-nota', maxlength: '200', placeholder: 'Nota (opcional)' });
    const zona = el('div', { class: 'stack' });
    const bOk = el('button', { type: 'button', class: 'btn btn-primary', id: 'ss-m-guardar' }, 'Guardar');
    const m = modal('Se llevó — ' + e.nombre, el('div', { class: 'stack' },
      el('p', { class: 'muted small', text: 'Se descuenta de esta semana. Cada producto va a precio ' + lis + ' salvo que elijas otro en ese renglón.' }),
      lista, bMas,
      el('div', { class: 'form-grid' }, el('div', { class: 'field' }, el('label', { for: 'ss-m-fecha', text: 'Fecha' }), iFecha),
        el('div', { class: 'field' }, el('label', { for: 'ss-m-nota', text: 'Nota' }), iNota)),
      total, bOk, zona));
    agregarFila();
    bOk.addEventListener('click', conBloqueo(bOk, async () => {
      montar(zona);
      const items = filas.map(f => ({ f, c: leerNum(f.cant.value) }));
      if (items.some(x => !x.f.sel.value)) return montar(zona, aviso('error', 'Elegí el producto en cada renglón (o quitá el que sobra).'));
      if (items.some(x => !(x.c > 0))) return montar(zona, aviso('error', 'Poné la cantidad en cada renglón.'));
      if (items.some(x => typeof precioFila(x.f) !== 'number')) return montar(zona, aviso('error', 'Hay un producto sin ese precio: cambiá Minorista/Mayorista en ese renglón.'));
      if (!FECHA_RE.test(iFecha.value)) return montar(zona, aviso('error', 'Elegí la fecha.'));
      const campos = { empleado_id: e.empleado_id, semana_desde: sem(), fecha: iFecha.value,
        items: items.map(x => ({ producto_id: Number(x.f.sel.value), cantidad: Math.round(x.c * 100) / 100, lista: x.f.lis.value })) };
      if (iNota.value.trim()) campos.nota = iNota.value.trim();
      await enviar('semanal_mercaderia', campos, zona, (r) => terminar(m, r));
    }, 'Guardando…'));
  }

  async function quitarMerc(e, mm) {
    if (!(await confirmar('Quitar', 'Quitar ' + fnum(mm.cantidad) + ' ' + mm.producto + ' de lo que se llevó ' + e.nombre + '. ¿Confirmás?', 'Quitar'))) return;
    const zona = el('div');
    const r = await enviar('semanal_mercaderia_quitar', { empleado_id: e.empleado_id, semana_desde: sem(), item_id: mm.item_id }, zona);
    if (!r) return montar(avisos, zona.firstChild || aviso('error', 'No se pudo quitar.'));
    toast('Quitado.'); cargar();
  }

  // 19/12: adelanto (igual que en el mes). La plata sale ahora de la cuenta elegida y se descuenta de esta semana.
  function abrirAdelanto(e) {
    const ctas = datos.cuentas || [];
    const fechaDef = datos.semana.hasta < hoyART() ? datos.semana.hasta : hoyART();
    const filas = [];
    const lista = el('div', { class: 'stack', id: 'ss-a-lista' });
    const total = el('p', { class: 'small', id: 'ss-a-total' });
    const calc = () => { const t = filas.reduce((a, f) => a + (numero(f.imp.value) > 0 ? Math.round(numero(f.imp.value) * 100) : 0), 0); total.textContent = filas.length > 1 && t ? 'Total de adelantos: ' + pesos(t / 100) : ''; };
    const agregarFila = () => {
      const n = filas.length + 1, prev = filas[filas.length - 1];
      const f = { imp: el('input', { class: 'input input-num', id: 'ss-a-imp-' + n, type: 'text', inputmode: 'decimal', placeholder: 'Importe', 'aria-label': 'Importe ' + n }),
        fecha: el('input', { class: 'input', id: 'ss-a-fecha-' + n, type: 'date', value: prev ? prev.fecha.value : fechaDef, max: hoyART(), 'aria-label': 'Fecha ' + n }),
        cta: el('select', { class: 'select', id: 'ss-a-cta-' + n, 'aria-label': 'Cuenta ' + n }, el('option', { value: '', text: '¿De qué cuenta sale?' }), ctas.map(k => el('option', { value: k.cuenta_id, text: k.nombre }))) };
      if (prev) f.cta.value = prev.cta.value; else if (ctas.length === 1) f.cta.value = ctas[0].cuenta_id;
      const quitar = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'aria-label': 'Quitar' }, 'Quitar');
      f.nodo = el('div', { class: 'row sl-a-fila' }, f.imp, f.fecha, f.cta, quitar);
      quitar.addEventListener('click', () => { if (filas.length === 1) return; filas.splice(filas.indexOf(f), 1); f.nodo.remove(); calc(); });
      f.imp.addEventListener('input', calc);
      filas.push(f); lista.appendChild(f.nodo); f.imp.focus();
    };
    const bMas = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', id: 'ss-a-mas' }, '+ Agregar otro adelanto');
    bMas.addEventListener('click', agregarFila);
    const iNota = el('input', { class: 'input', id: 'ss-a-nota', maxlength: '200', placeholder: 'Nota (opcional)' });
    const zona = el('div', { class: 'stack' });
    const bOk = el('button', { type: 'button', class: 'btn btn-primary', id: 'ss-a-guardar' }, 'Registrar');
    const m = modal('Adelanto — ' + e.nombre, el('div', { class: 'stack' },
      el('p', { class: 'muted small', text: 'La plata sale ahora de la cuenta elegida y se descuenta de la semana del ' + ddmm(datos.semana.desde) + ' al ' + ddmm(datos.semana.hasta) + '. Podés cargar varios adelantos.' }),
      lista, bMas,
      el('div', { class: 'field' }, el('label', { for: 'ss-a-nota', text: 'Nota' }), iNota),
      total, bOk, zona));
    agregarFila();
    let guardados = 0;
    bOk.addEventListener('click', conBloqueo(bOk, async () => {
      montar(zona);
      const items = filas.map(f => ({ f, imp: numero(f.imp.value) }));
      if (items.some(x => !(x.imp > 0))) return montar(zona, aviso('error', 'Poné el importe en cada renglón (o quitá el que sobra).'));
      if (items.some(x => !x.f.cta.value)) return montar(zona, aviso('error', 'Elegí la cuenta en cada renglón.'));
      if (items.some(x => !FECHA_RE.test(x.f.fecha.value))) return montar(zona, aviso('error', 'Elegí la fecha en cada renglón.'));
      const tot = items.reduce((a, x) => a + Math.round(x.imp * 100), 0) / 100;
      const txt = items.length === 1 ? 'Adelanto de ' + pesos(items[0].imp) + ' a ' + e.nombre + ' desde ' + items[0].f.cta.options[items[0].f.cta.selectedIndex].text + '. ¿Confirmás?'
        : items.length + ' adelantos a ' + e.nombre + ' por ' + pesos(tot) + ' en total. ¿Confirmás?';
      if (!(await confirmar('Confirmar adelanto', txt, 'Registrar'))) return;
      for (const x of items) {
        const campos = { empleado_id: e.empleado_id, semana_desde: sem(), fecha: x.f.fecha.value, importe: x.imp, cuenta_financiera_id: x.f.cta.value };
        if (iNota.value.trim()) campos.nota = iNota.value.trim();
        const r = await enviar('semanal_adelanto', campos, zona, null);
        if (!r) { if (guardados) montar(zona, aviso('error', 'Se guardaron ' + guardados + ' y falló uno. Los que ya se guardaron se sacaron de la lista: volvé a tocar Registrar para el resto.')); return; }
        guardados += 1; filas.splice(filas.indexOf(x.f), 1); x.f.nodo.remove(); calc();
      }
      terminar(m, { mensaje: guardados === 1 ? 'Adelanto registrado.' : 'Se registraron ' + guardados + ' adelantos.' });
    }, 'Registrando…'));
  }

  // 19/12: descuento (por un fallo, una rotura, etc.). No sale plata de ninguna cuenta.
  function abrirDescuento(e) {
    const fechaDef = datos.semana.hasta < hoyART() ? datos.semana.hasta : hoyART();
    const iImp = el('input', { class: 'input input-num', id: 'ss-ds-imp', type: 'text', inputmode: 'decimal', placeholder: 'Importe' });
    const iFecha = el('input', { class: 'input', id: 'ss-ds-fecha', type: 'date', value: fechaDef, max: hoyART() });
    const iMot = el('input', { class: 'input', id: 'ss-ds-motivo', maxlength: '200', placeholder: 'Ej.: error en la elaboración de bizcochos' });
    const zona = el('div', { class: 'stack' });
    const bOk = el('button', { type: 'button', class: 'btn btn-primary', id: 'ss-ds-guardar' }, 'Registrar descuento');
    const m = modal('Descuento — ' + e.nombre, el('div', { class: 'stack' },
      el('p', { class: 'muted small', text: 'Se resta del sueldo de la semana del ' + ddmm(datos.semana.desde) + ' al ' + ddmm(datos.semana.hasta) + '. No sale plata de ninguna cuenta. El motivo sale en el recibo.' }),
      el('div', { class: 'form-grid' }, el('div', { class: 'field' }, el('label', { for: 'ss-ds-imp', text: 'Importe' }), iImp),
        el('div', { class: 'field' }, el('label', { for: 'ss-ds-fecha', text: 'Fecha' }), iFecha),
        el('div', { class: 'field' }, el('label', { for: 'ss-ds-motivo', text: 'Motivo' }), iMot)),
      bOk, zona));
    bOk.addEventListener('click', conBloqueo(bOk, async () => {
      montar(zona);
      const imp = numero(iImp.value);
      if (!(imp > 0)) return montar(zona, aviso('error', 'Poné el importe.'));
      if (!FECHA_RE.test(iFecha.value)) return montar(zona, aviso('error', 'Elegí la fecha.'));
      if (iMot.value.trim().length < 3) return montar(zona, aviso('error', 'Escribí el motivo del descuento.'));
      if (!(await confirmar('Confirmar descuento', 'Descontar ' + pesos(imp) + ' del sueldo de esta semana de ' + e.nombre + '. ¿Confirmás?', 'Descontar'))) return;
      await enviar('semanal_descuento', { empleado_id: e.empleado_id, semana_desde: sem(), fecha: iFecha.value, importe: imp, nota: iMot.value.trim() }, zona, (r) => terminar(m, r));
    }, 'Registrando…'));
    iImp.focus();
  }

  // 19/12: anular un adelanto o un descuento cargado por error (queda registrado como anulado).
  async function anular(e, itemId, txt) {
    const motivo = await pedirMotivo(txt);
    if (!motivo) return;
    const zona = el('div');
    const r = await enviar('semanal_anular', { empleado_id: e.empleado_id, semana_desde: sem(), item_id: itemId, motivo }, zona);
    if (!r) return montar(avisos, zona.firstChild || aviso('error', 'No se pudo anular.'));
    toast(r.mensaje || 'Anulado.'); cargar();
  }

  // 19/12: a qué precio se descuenta lo que se lleva (mismo botón que en el mes; desde ahora, lo cargado no cambia).
  async function cambiarLista(e) {
    const nueva = e.lista_mercaderia === 'mayorista' ? 'minorista' : 'mayorista';
    if (!(await confirmar('Precio de lo que se lleva', 'Desde ahora, lo que se lleve ' + e.nombre + ' se descuenta a precio ' + nueva + '. Lo que ya está cargado no cambia. ¿Confirmás?', 'Cambiar'))) return;
    const zona = el('div');
    const r = await enviar('sueldos_lista_mercaderia', { empleado_id: e.empleado_id, lista: nueva }, zona);
    if (!r) return montar(avisos, zona.firstChild || aviso('error', 'No se pudo cambiar.'));
    toast(r.mensaje || 'Listo.'); cargar();
  }

  async function abrirLiquidar(e) {
    const zona = el('div', { class: 'stack', id: 'ss-liq-zona' });
    const m = modal('Liquidar semana — ' + e.nombre, zona);
    montar(zona, el('div', { class: 'skeleton' }));
    const campos = { empleado_id: e.empleado_id, semana_desde: sem() };
    const r = await enviar('previsualizar_semanal_liquidar', campos, zona);
    if (!r) return;
    const p = r.datos;
    const fila = (a, b2, fuerte) => el('div', { class: 'row' }, el(fuerte ? 'strong' : 'span', { text: a }), el('span', { class: 'spacer' }), el(fuerte ? 'strong' : 'span', { text: b2 }));
    const z2 = el('div', { class: 'stack' });
    const bOk = el('button', { type: 'button', class: 'btn btn-gold', id: 'ss-confirmar' }, 'Liquidar ' + pesos(p.a_pagar));
    montar(zona, el('p', { class: 'muted small', text: 'Semana del domingo ' + ddmm(datos.semana.desde) + ' al sábado ' + ddmm(datos.semana.hasta) + '.' }),
      el('div', { class: 'stack small', id: 'ss-detalle' },
        (p.lineas || []).map(l => fila(l.concepto + ' ' + fnum(l.cantidad) + ' × ' + pesos(l.unitario), pesos(l.importe))),
        fila('Total trabajado', pesos(p.bruto), true),
        (p.mercaderia || []).map(x => fila('Se llevó: ' + fnum(x.cantidad) + ' ' + x.producto, '− ' + pesos(x.importe))),
        (p.descuentos || []).map(x => fila('Descuento ' + ddmm(x.fecha) + ': ' + x.motivo, '− ' + pesos(x.importe))),
        (p.adelantos || []).map(x => fila('Adelanto ' + ddmm(x.fecha), '− ' + pesos(x.importe))),
        fila('A pagar', pesos(p.a_pagar), true)),
      el('p', { class: 'muted small', text: 'Al confirmar queda como sueldo a pagar en Cuentas por pagar' + (p.adelantos_total ? ' (' + pesos(p.obligacion) + ', con ' + pesos(p.adelantos_total) + ' ya adelantados)' : '') + '. Lo que falta se paga después con el botón Pagar, en una o varias veces.' }),
      bOk, z2);
    bOk.addEventListener('click', conBloqueo(bOk, async () => { montar(z2); await enviar('semanal_liquidar', campos, z2, (r2) => terminar(m, r2)); }, 'Liquidando…'));
  }

  async function abrirRehacer(e) {
    const iMot = el('input', { class: 'input', id: 'ss-r-motivo', maxlength: '200', placeholder: 'Ej.: estaban mal los días' });
    const zona = el('div', { class: 'stack' });
    const bOk = el('button', { type: 'button', class: 'btn btn-danger', id: 'ss-r-ok' }, 'Rehacer liquidación');
    const m = modal('Rehacer liquidación — ' + e.nombre, el('div', { class: 'stack' },
      el('p', { class: 'muted small', text: 'Se deshace la liquidación de esta semana para poder corregir y volver a liquidar. Solo se puede si todavía no tiene pagos.' }),
      el('div', { class: 'field' }, el('label', { for: 'ss-r-motivo', text: 'Motivo' }), iMot), bOk, zona));
    bOk.addEventListener('click', conBloqueo(bOk, async () => {
      montar(zona);
      if (iMot.value.trim().length < 3) return montar(zona, aviso('error', 'Escribí el motivo.'));
      await enviar('semanal_desliquidar', { empleado_id: e.empleado_id, semana_desde: sem(), motivo: iMot.value.trim() }, zona, (r) => terminar(m, r));
    }, 'Deshaciendo…'));
  }

  async function pasarAMes(e) {
    if (!(await confirmar('Cobro por mes', e.nombre + ' vuelve a cobrar por mes y aparece en "Sueldos del mes". Lo cargado por semana no se borra. ¿Confirmás?', 'Confirmar'))) return;
    const zona = el('div');
    const r = await enviar('semanal_config', { empleado_id: e.empleado_id, semanal: false }, zona);
    if (!r) return montar(avisos, zona.firstChild || aviso('error', 'No se pudo cambiar.'));
    toast(r.mensaje || 'Listo.'); cargar();
  }

  cargar();
}

function pedirMotivo(txt) {
  return new Promise((resolve) => {
    const i = el('input', { class: 'input', id: 'ss-motivo', maxlength: '200', placeholder: 'Motivo' });
    let listo = false;
    const fin = (v) => { if (listo) return; listo = true; m.cerrar(); resolve(v); };
    const bOk = el('button', { type: 'button', class: 'btn btn-danger', id: 'ss-anular-ok' }, 'Anular');
    bOk.addEventListener('click', () => { const v = i.value.trim(); if (v.length < 3) { i.focus(); return; } fin(v); });
    const m = modal('Anular', el('div', { class: 'stack' }, el('p', { text: txt }), el('div', { class: 'field' }, el('label', { for: 'ss-motivo', text: '¿Por qué se anula?' }), i),
      el('div', { class: 'row' }, bOk, el('button', { type: 'button', class: 'btn btn-ghost', onclick: () => fin(null) }, 'Cancelar'))));
    const obs = new MutationObserver(() => { if (!document.body.contains(m.cuerpo)) { obs.disconnect(); fin(null); } });
    obs.observe(document.body, { childList: true });
  });
}

// 19/12: recibo impreso, igual que el del mes.
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function imprimir(e, semana) {
  const fila = (a, b, cls) => '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + esc(a) + '</td><td style="text-align:right">' + esc(b) + '</td></tr>';
  const html = '<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Sueldo ' + esc(e.nombre) + '</title><style>body{font-family:system-ui,sans-serif;padding:24px;max-width:520px}h1{font-size:20px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:12px}td{padding:6px 4px;border-bottom:1px solid #ddd}.t td{font-weight:700;border-top:2px solid #333}.m{color:#666;font-size:12px}</style></head><body>'
    + '<h1>Golden — Sueldo semana ' + esc(ddmm(semana.desde)) + ' al ' + esc(ddmm(semana.hasta)) + '</h1><div>' + esc(e.nombre) + '</div><table>'
    + (e.lineas || []).map(l => fila(l.concepto + ' ' + fnum(l.cantidad) + ' × ' + pesos(l.unitario), pesos(l.importe))).join('')
    + fila('Total trabajado', pesos(e.bruto), 't')
    + (e.mercaderia || []).map(m => fila('Se llevó ' + ddmm(m.fecha) + ': ' + fnum(m.cantidad) + ' ' + (m.unidad || '') + ' ' + m.producto, '− ' + pesos(m.importe))).join('')
    + (e.descuentos || []).map(a => fila('Descuento ' + ddmm(a.fecha) + ': ' + a.motivo, '− ' + pesos(a.importe))).join('')
    + (e.adelantos || []).map(a => fila('Adelanto ' + ddmm(a.fecha), '− ' + pesos(a.importe))).join('')
    + fila('A pagar', pesos(e.a_pagar), 't') + '</table><p class="m">Comprobante interno.</p></body></html>';
  const fr = el('iframe', { title: 'Impresión de sueldo', 'aria-hidden': 'true', class: 'gb-frame' });
  document.body.appendChild(fr);
  const w = fr.contentWindow;
  w.document.open(); w.document.write(html); w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch (err) { toast('No se pudo abrir la impresión.'); } setTimeout(() => fr.remove(), 60000); }, 200);
}
