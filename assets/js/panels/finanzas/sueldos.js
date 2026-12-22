// Admin Finanzas → Cuentas por pagar → Sueldos (26/10). Liquidación mensual por jornada, copiada de la planilla firmada.
// - Por empleado: días trabajados (Liam: por tipo de jornada) y horas extra del mes.
// - Mercadería que se llevó y adelantos (sale plata de una cuenta): se descuentan.
// - 29/11: la mercadería va a precio minorista; por empleado se puede pasar a mayorista (botón en la tarjeta)
//   y en cada producto que se carga se puede elegir minorista o mayorista.
// - 06/11: Descuentos (por un fallo, etc.): se restan del sueldo, no mueven plata. Todo va al mes que se está mirando
//   (un adelanto del 4/11 cargado viendo octubre se descuenta de octubre).
// - Liquidar: arma el sueldo del mes y lo deja en Deudas para pagar (con los adelantos ya descontados).
// El backend (GOLDEN - Sueldos) valida y calcula todo; acá solo se muestra y se envía.
import * as ops from '../../ops.js';
import { el, montar, aviso, modal, confirmar, conBloqueo, toast } from '../../ui.js';
import { numero } from './comun.js';

const TIPO = 'admin_finanzas';
const MES_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const hoyART = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const money = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 });
const pesos = (v) => (typeof v === 'number' && Number.isFinite(v) ? money.format(v) : '—');
const fnum = (v) => (typeof v === 'number' && Number.isFinite(v) ? String(Math.round(v * 100) / 100).replace('.', ',') : '0');
const ddmm = (f) => (FECHA_RE.test(f || '') ? f.slice(8, 10) + '/' + f.slice(5, 7) : '—');
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombreMes = (p) => (MES_RE.test(p || '') ? MESES[Number(p.slice(5, 7)) - 1] + ' ' + p.slice(0, 4) : p);
// Del 1 al 10 se liquida el mes que cerró: por defecto se muestra el mes anterior hasta el día 10.
const mesPorDefecto = () => { const h = hoyART(); const [y, m, d] = h.split('-').map(Number); if (d > 10) return h.slice(0, 7); const t = new Date(Date.UTC(y, m - 2, 1)); return t.toISOString().slice(0, 7); };
const leerNum = (v) => { const t = String(v == null ? '' : v).trim(); if (t === '') return 0; const n = Number(t.replace(',', '.')); return Number.isFinite(n) ? n : NaN; };
const errorDe = (r) => aviso('error', (r && r.mensaje) || 'No se pudo completar.', r && r.codigo);
// 29/11: precio al que se descuenta lo que se lleva cada empleado (minorista salvo que se elija mayorista).
const listaDe = (e) => (e && e.lista_mercaderia === 'mayorista' ? 'mayorista' : 'minorista');
const precioDe = (p, lista) => (p ? (lista === 'mayorista' ? p.precio_mayorista : p.precio_minorista) : null);
const conLista = (m) => (m.lista ? ' · ' + m.lista : '');

export function vistaSueldos(ctx, cont) {
  const iMes = el('input', { class: 'input', id: 'sl-mes', type: 'month', value: mesPorDefecto(), max: hoyART().slice(0, 7) });
  const bVer = el('button', { type: 'button', class: 'btn btn-primary', id: 'sl-ver' }, 'Ver mes');
  const avisos = el('div', { class: 'stack', id: 'sl-aviso' });
  const cuerpo = el('div', { class: 'stack', id: 'sl-cuerpo' });
  montar(cont,
    el('div', { class: 'card stack' },
      el('div', { class: 'card-head' }, el('h2', { text: 'Sueldos del mes' })),
      el('p', { class: 'muted small', text: 'Cargá los días y horas extra de la planilla firmada, lo que se llevó cada uno, los adelantos y los descuentos. Todo se descuenta del mes que estás mirando. Del 1 al 10 liquidá el mes que cerró: queda como sueldo a pagar (botón Pagar).' }),
      el('div', { class: 'row' }, el('div', { class: 'field' }, el('label', { for: 'sl-mes', text: 'Mes' }), iMes), bVer)),
    avisos, cuerpo);
  let datos = null;
  let pagos = {};

  async function cargar() {
    montar(avisos);
    if (!MES_RE.test(iMes.value)) return montar(avisos, aviso('error', 'Elegí un mes.'));
    montar(cuerpo, el('div', { class: 'skeleton' }), el('div', { class: 'skeleton' }));
    // 09/12: junto con el mes se leen las deudas para mostrar si cada sueldo liquidado ya está pagado.
    const [res, resD] = await Promise.all([ctx.pedir(TIPO, 'sueldos_mes', { periodo: iMes.value }), ctx.pedir(TIPO, 'deudas', {})]);
    if (res.falla) return montar(cuerpo, aviso('error', 'No pudimos conectar. Probá de nuevo.'));
    if (ctx.revisarFinSesion(res.r)) return;
    if (!res.r.success) return montar(cuerpo, errorDe(res.r));
    datos = res.r.datos;
    pagos = {};
    if (resD && !resD.falla && resD.r && resD.r.success) for (const x of ((resD.r.datos || {}).deudas || [])) pagos[x.deuda_id] = x;
    pintar();
  }
  bVer.addEventListener('click', conBloqueo(bVer, cargar, 'Cargando…'));

  function pintar() {
    const d = datos;
    const lista = d.empleados || [];
    if (!lista.length) return montar(cuerpo, aviso('info', 'No hay empleados activos. Se cargan con "Nuevo empleado".'));
    montar(cuerpo,
      el('div', { class: 'card row', id: 'sl-resumen' }, el('strong', { text: nombreMes(d.periodo) }), el('span', { class: 'spacer' }),
        el('span', { text: 'Total a pagar: ' }), el('strong', { id: 'sl-total', text: pesos(d.totales && d.totales.a_pagar) }),
        // 09/12: lo que todavía falta pagar (los sueldos ya pagados no cuentan).
        el('span', { text: ' · Falta pagar: ' }), el('strong', { id: 'sl-falta', text: pesos(lista.reduce((a, e) => a + faltaDe(e), 0)) })),
      lista.map(e => tarjetaEmpleado(e)));
  }

  // 09/12 (pedido de la usuaria): estado de pago del sueldo liquidado, según su deuda en Cuentas por pagar.
  function pagoDe(e) { const liq = e.liquidado; const x = liq ? pagos[liq.deuda_id] : null; return x && x.estado !== 'anulada' ? x : null; }
  function faltaDe(e) { const t = e.totales || {}; if (!e.liquidado) return typeof t.a_pagar === 'number' ? t.a_pagar : 0; const x = pagoDe(e); return x ? (x.saldo_pendiente || 0) : (typeof t.a_pagar === 'number' ? t.a_pagar : 0); }

  function tarjetaEmpleado(e) {
    const t = e.totales || {};
    const liq = e.liquidado;
    const pg = pagoDe(e);
    const pagado = !!(pg && pg.estado === 'pagada');
    const tarifa = !e.tarifa ? 'Sin sueldo cargado' : e.tarifa.tipo === 'jornadas'
      ? e.tarifa.tarifas.map(x => x.etiqueta + ' ' + pesos(x.importe)).join(' · ')
      : (e.tarifa.tipo === 'diario' ? pesos(e.tarifa.importe) + ' por día · hora extra ' + pesos(e.tarifa.hora_extra) : pesos(e.tarifa.importe) + ' (' + e.tarifa.tipo + ')');
    const trasladoTxt = e.traslado ? ' · traslado pan ' + pesos(e.traslado) + ' por día' : '';
    const a = e.asistencia || { dias: {}, horas_extra: {} };
    const jornadas = e.tarifa && e.tarifa.tipo === 'jornadas';
    const resumenDias = !a.cargada ? 'Sin cargar' : jornadas
      ? ['normal ' + fnum(a.dias.normal), '4 hs ' + fnum(a.dias.cuatro_horas), 'reparto ' + fnum(a.dias.reparto)].join(' · ') + ' · ' + fnum((a.horas_extra.normal || 0) + (a.horas_extra.reparto || 0)) + ' h extra'
      : fnum(a.dias.normal) + ' días · ' + fnum(a.horas_extra.normal) + ' h extra';
    const resumenTraslado = a.cargada && e.traslado ? ' · traslado pan ' + fnum(a.dias.traslado || 0) + ' días' : '';
    // 22/12: otros sueldos por día cargados ese mes (ej. 2 días a $40.000).
    const resumenOtros = a.cargada && (a.otros || []).length ? ' · ' + a.otros.map(o => (o.dias ? fnum(o.dias) + ' días' : '') + (o.horas ? (o.dias ? ' y ' : '') + fnum(o.horas) + ' h extra' : '') + ' a ' + pesos(o.precio)).join(' · ') : '';
    const b = (txt, cls, fn, id) => { const x = el('button', { type: 'button', class: 'btn btn-sm ' + cls, 'data-emp': e.empleado_id, id }, txt); x.addEventListener('click', fn); return x; };
    const pagar = liq && /^DEU-[0-9A-F]{16}$/.test(liq.deuda_id || '') ? el('a', { class: 'btn btn-sm ' + (pagado ? 'btn-ghost' : 'btn-gold'), href: '#/finanzas/pagar/deuda/' + liq.deuda_id, 'data-emp': e.empleado_id }, pagado ? 'Ver pago' : 'Pagar') : null;
    const acciones = liq ? [pagar, b('Imprimir', 'btn-ghost', () => imprimir(e, datos.periodo)), pagado ? null : b('Rehacer liquidación', 'btn-ghost', () => abrirRehacer(e), 'sl-rehacer-' + e.empleado_id)]
      : [b('Cargar días', 'btn-primary', () => abrirDias(e), 'sl-dias-' + e.empleado_id), b('Se llevó', 'btn-ghost', () => abrirMercaderia(e)), b('Adelanto', 'btn-ghost', () => abrirAdelanto(e)), b('Descuento', 'btn-ghost', () => abrirDescuento(e), 'sl-desc-' + e.empleado_id),
        b('Liquidar', 'btn-gold', () => abrirLiquidar(e), 'sl-liq-' + e.empleado_id)];
    const filaNov = (txt, imp, id) => el('div', { class: 'row small' }, el('span', { text: txt }), el('span', { class: 'spacer' }), el('span', { text: '− ' + pesos(imp) }),
      liq ? null : (() => { const x = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'data-anular': id }, 'Anular'); x.addEventListener('click', () => anular(id, txt)); return x; })());
    return el('div', { class: 'card stack sl-emp', 'data-emp': e.empleado_id },
      el('div', { class: 'card-head' }, el('h3', { text: e.nombre }), el('span', { class: 'spacer' }),
        liq ? el('span', { class: 'chip ok', text: 'Liquidado ' + ddmm(liq.fecha) }) : null,
        pagado ? el('span', { class: 'chip ok', 'data-pagado': 'true', text: 'Pagado' }) : (pg && pg.estado === 'parcialmente_pagada' ? el('span', { class: 'chip warn', text: 'Falta pagar ' + pesos(pg.saldo_pendiente) }) : null)),
      el('p', { class: 'muted small', text: tarifa + trasladoTxt }),
      el('div', { class: 'row small' }, el('span', { class: 'muted', text: 'Lo que se lleva se descuenta a precio ' + listaDe(e) }), el('span', { class: 'spacer' }),
        b(listaDe(e) === 'mayorista' ? 'Pasar a minorista' : 'Pasar a mayorista', 'btn-ghost', () => cambiarLista(e), 'sl-lista-' + e.empleado_id)),
      el('p', { class: 'small', text: 'Mes: ' + resumenDias + resumenTraslado + resumenOtros }),
      // 22/12: si no tiene sueldo por día, se avisa y se puede cargar desde acá.
      !e.tarifa ? el('div', { class: 'row small' }, el('span', { class: 'chip warn', text: 'Falta cargar el sueldo por día' }), el('a', { class: 'btn btn-gold btn-sm', href: '#/finanzas/pagar/empleado/' + e.empleado_id, 'data-emp': e.empleado_id }, 'Cargar sueldo')) : null,
      (e.lineas || []).length ? el('div', { class: 'stack small' }, e.lineas.map(l => el('div', { class: 'row' }, el('span', { text: l.concepto + ' ' + fnum(l.cantidad) + ' × ' + pesos(l.unitario) }), el('span', { class: 'spacer' }), el('span', { text: pesos(l.importe) })))) : null,
      (e.mercaderia || []).map(m => filaNov('Se llevó ' + ddmm(m.fecha) + ': ' + fnum(m.cantidad) + ' ' + (m.unidad || '') + ' ' + m.producto + conLista(m), m.importe, m.novedad_id)),
      (e.adelantos || []).map(x => filaNov('Adelanto ' + ddmm(x.fecha) + ' (' + x.cuenta + ')', x.importe, x.novedad_id)),
      (e.descuentos || []).map(x => filaNov('Descuento ' + ddmm(x.fecha) + ': ' + x.motivo, x.importe, x.novedad_id)),
      el('div', { class: 'row' }, el('strong', { text: 'A pagar' }), el('span', { class: 'spacer' }), el('strong', { class: 'sl-apagar', text: pesos(t.a_pagar) })),
      (e.avisos || []).length ? aviso('info', e.avisos.join(' ')) : null,
      el('div', { class: 'row' }, acciones));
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

  // 29/11: elegir a qué precio se descuenta lo que se lleva (desde ahora; lo ya cargado no cambia).
  async function cambiarLista(e) {
    const nueva = listaDe(e) === 'mayorista' ? 'minorista' : 'mayorista';
    if (!(await confirmar('Precio de lo que se lleva', 'Desde ahora, lo que se lleve ' + e.nombre + ' se descuenta a precio ' + nueva + '. Lo que ya está cargado no cambia. ¿Confirmás?', 'Cambiar'))) return;
    const zona = el('div');
    const r = await enviar('sueldos_lista_mercaderia', { empleado_id: e.empleado_id, lista: nueva }, zona);
    if (!r) return montar(avisos, zona.firstChild || aviso('error', 'No se pudo cambiar.'));
    toast(r.mensaje || 'Listo.'); cargar();
  }

  // 22/12 (pedido de la usuaria): además del sueldo de siempre, renglones "días × sueldo" con sus horas extra (ese sueldo ÷ 8),
  // para los días que se pagaron a otro precio (ej. 2 días a $40.000 con 2 h extra a $5.000). El total se ve mientras se carga.
  function abrirDias(e) {
    const jornadas = e.tarifa && e.tarifa.tipo === 'jornadas';
    const diario = e.tarifa && e.tarifa.tipo === 'diario' ? e.tarifa.importe : null;
    const a = e.asistencia || { dias: {}, horas_extra: {} };
    const inp = (id, v, step) => el('input', { class: 'input input-num', id, type: 'number', min: '0', step: step || '0.5', inputmode: 'decimal', value: a.cargada ? String(v || 0) : '' });
    const campo = (id, txt, i) => el('div', { class: 'field' }, el('label', { for: id, text: txt }), i);
    const f = jornadas
      ? { dn: inp('sl-d-normal', a.dias.normal), d4: inp('sl-d-cuatro', a.dias.cuatro_horas), dr: inp('sl-d-reparto', a.dias.reparto), hn: inp('sl-h-normal', (a.horas_extra.normal || 0) + (a.horas_extra.reparto || 0)) }
      : { dn: inp('sl-d-normal', a.dias.normal), hn: inp('sl-h-normal', a.horas_extra.normal) };
    // 06/11: traslado de pan (llevar pan de una panadería a otra), solo para quien tiene ese importe (Isma y Franco).
    if (e.traslado) f.dt = inp('sl-d-traslado', a.dias.traslado);
    const campoTraslado = e.traslado ? campo('sl-d-traslado', 'Traslado pan (' + pesos(e.traslado) + ' c/u)', f.dt) : null;
    // Otros sueldos por día
    const otros = [];
    const listaOtros = el('div', { class: 'stack', id: 'sl-otros' });
    const total = el('p', { class: 'small', id: 'sl-d-total' });
    const calc = () => {
      let t = 0;
      if (diario !== null) t += Math.round((leerNum(f.dn.value) || 0) * diario) + Math.round((leerNum(f.hn.value) || 0) * diario / 8);
      if (e.traslado && f.dt) t += Math.round((leerNum(f.dt.value) || 0) * e.traslado);
      for (const o of otros) { const pr = numero(o.precio.value); if (pr > 0) { t += Math.round((leerNum(o.dias.value) || 0) * pr) + Math.round((leerNum(o.horas.value) || 0) * pr / 8); o.hora.textContent = 'Cada hora extra de estos días: ' + pesos(Math.round(pr / 8)); } else o.hora.textContent = ''; }
      total.textContent = (jornadas ? '' : 'Total trabajado: ' + pesos(t)) ;
    };
    const agregarOtro = (v) => {
      const n = otros.length + 1;
      const o = { dias: el('input', { class: 'input input-num', id: 'sl-o-dias-' + n, type: 'number', min: '0', step: '0.5', inputmode: 'decimal', placeholder: 'Días', 'aria-label': 'Días ' + n, value: v ? String(v.dias || 0) : '' }),
        precio: el('input', { class: 'input input-num', id: 'sl-o-precio-' + n, type: 'text', inputmode: 'decimal', placeholder: 'Sueldo por día $', 'aria-label': 'Sueldo por día ' + n, value: v ? String(v.precio) : '' }),
        horas: el('input', { class: 'input input-num', id: 'sl-o-horas-' + n, type: 'number', min: '0', step: '0.5', inputmode: 'decimal', placeholder: 'Horas extra', 'aria-label': 'Horas extra ' + n, value: v ? String(v.horas || 0) : '' }),
        hora: el('span', { class: 'muted small' }) };
      const quitar = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'aria-label': 'Quitar' }, 'Quitar');
      o.nodo = el('div', { class: 'card stack sl-o-fila' }, el('div', { class: 'row' }, el('strong', { text: 'Días a otro sueldo' }), el('span', { class: 'spacer' }), quitar),
        el('div', { class: 'form-grid' }, campo('sl-o-dias-' + n, 'Días', o.dias), campo('sl-o-precio-' + n, 'Sueldo por día ($)', o.precio), campo('sl-o-horas-' + n, 'Horas extra de esos días', o.horas)), o.hora);
      quitar.addEventListener('click', () => { otros.splice(otros.indexOf(o), 1); o.nodo.remove(); calc(); });
      [o.dias, o.precio, o.horas].forEach(i => i.addEventListener('input', calc));
      otros.push(o); listaOtros.appendChild(o.nodo); if (!v) o.dias.focus();
      calc();
    };
    (a.otros || []).forEach(v => agregarOtro(v));
    const bOtro = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', id: 'sl-o-mas' }, '+ Días a otro sueldo');
    bOtro.addEventListener('click', () => agregarOtro(null));
    Object.values(f).forEach(i => i.addEventListener('input', calc));
    const zona = el('div', { class: 'stack' });
    const bOk = el('button', { type: 'button', class: 'btn btn-primary', id: 'sl-dias-guardar' }, 'Guardar');
    const nombreSueldo = diario !== null ? ' a ' + pesos(diario) : '';
    const m = modal('Días de ' + nombreMes(datos.periodo) + ' — ' + e.nombre, el('div', { class: 'stack' },
      el('p', { class: 'muted small', text: 'Copiá lo que dice la planilla firmada. Se pueden poner medios días o medias horas (0,5). Si algunos días cobró otro sueldo, tocá "+ Días a otro sueldo": la hora extra de esos días se calcula con ese sueldo (÷ 8).' }),
      jornadas ? el('div', { class: 'form-grid' }, campo('sl-d-normal', 'Días de jornada normal', f.dn), campo('sl-d-cuatro', 'Días de 4 horas', f.d4), campo('sl-d-reparto', 'Días de 8 hs con reparto', f.dr),
        campo('sl-h-normal', 'Horas extra', f.hn), campoTraslado)
        : el('div', { class: 'form-grid' }, campo('sl-d-normal', 'Días trabajados' + nombreSueldo, f.dn), campo('sl-h-normal', 'Horas extra de esos días' + (diario !== null ? ' (' + pesos(Math.round(diario / 8)) + ' c/u)' : ''), f.hn), campoTraslado),
      listaOtros, bOtro, total, bOk, zona));
    calc();
    bOk.addEventListener('click', conBloqueo(bOk, async () => {
      montar(zona);
      const v = Object.fromEntries(Object.entries(f).map(([k, i]) => [k, leerNum(i.value)]));
      if (Object.values(v).some(x => !Number.isFinite(x) || x < 0)) return montar(zona, aviso('error', 'Revisá los números.'));
      const ot = [];
      for (const o of otros) {
        const d = leerNum(o.dias.value), h = leerNum(o.horas.value), pr = numero(o.precio.value);
        if (!Number.isFinite(d) || !Number.isFinite(h) || d < 0 || h < 0) return montar(zona, aviso('error', 'Revisá los días y horas de los otros sueldos.'));
        if (!d && !h) continue;
        if (!(pr > 0)) return montar(zona, aviso('error', 'Poné el sueldo por día en cada renglón de "otro sueldo".'));
        ot.push({ dias: d, precio: pr, horas: h });
      }
      const campos = { empleado_id: e.empleado_id, periodo: datos.periodo,
        dias: Object.assign(jornadas ? { normal: v.dn, cuatro_horas: v.d4, reparto: v.dr } : { normal: v.dn }, e.traslado ? { traslado: v.dt } : {}, ot.length ? { otros: ot } : {}),
        // 06/11: Liam ya no tiene horas extra con reparto; todas se pagan como las del día común.
        horas_extra: jornadas ? { normal: v.hn, reparto: 0 } : { normal: v.hn } };
      await enviar('sueldos_asistencia', campos, zona, (r) => terminar(m, r));
    }, 'Guardando…'));
  }

  // 06/11: se pueden cargar varios productos de una vez (misma fecha). Cada uno se guarda como un registro aparte.
  function abrirMercaderia(e) {
    const lis = listaDe(e);
    const prods = (datos.productos || []).filter(p => typeof p.precio_minorista === 'number' || typeof p.precio_mayorista === 'number');
    const opciones = () => [el('option', { value: '', text: 'Elegí el producto' })].concat(prods.map(p => el('option', { value: String(p.producto_id), text: p.nombre + (p.unidad && p.unidad !== '1' ? ' (' + p.unidad + ')' : '') })));
    const precioFila = (f) => precioDe(prods.find(x => String(x.producto_id) === f.sel.value), f.lis.value);
    const filas = [];
    const lista = el('div', { class: 'stack', id: 'sl-m-lista' });
    const total = el('p', { class: 'small', id: 'sl-m-total' });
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
      const f = { sel: el('select', { class: 'select', id: 'sl-m-prod-' + n, 'aria-label': 'Producto ' + n }, opciones()),
        cant: el('input', { class: 'input input-num', id: 'sl-m-cant-' + n, type: 'text', inputmode: 'decimal', placeholder: 'Cantidad', 'aria-label': 'Cantidad ' + n }),
        // 29/11: precio de este producto (viene con el del empleado; se puede cambiar solo para este).
        lis: el('select', { class: 'select', id: 'sl-m-lista-' + n, 'aria-label': 'Precio ' + n }, el('option', { value: 'minorista', text: 'Minorista' }), el('option', { value: 'mayorista', text: 'Mayorista' })),
        precio: el('span', { class: 'muted small', id: 'sl-m-precio-' + n }) };
      f.lis.value = lis;
      const quitar = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'aria-label': 'Quitar' }, 'Quitar');
      f.nodo = el('div', { class: 'row sl-m-fila' }, f.sel, f.cant, f.lis, f.precio, quitar);
      quitar.addEventListener('click', () => { if (filas.length === 1) return; filas.splice(filas.indexOf(f), 1); f.nodo.remove(); calc(); });
      f.sel.addEventListener('change', calc); f.cant.addEventListener('input', calc); f.lis.addEventListener('change', calc);
      filas.push(f); lista.appendChild(f.nodo); f.sel.focus();
    };
    const bMas = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', id: 'sl-m-mas' }, '+ Agregar otro producto');
    bMas.addEventListener('click', agregarFila);
    const iFecha = el('input', { class: 'input', id: 'sl-m-fecha', type: 'date', value: hoyART() <= finMes(datos.periodo) ? hoyART() : finMes(datos.periodo), max: hoyART() });
    const iNota = el('input', { class: 'input', id: 'sl-m-nota', maxlength: '200', placeholder: 'Nota (opcional)' });
    const zona = el('div', { class: 'stack' });
    const bOk = el('button', { type: 'button', class: 'btn btn-primary', id: 'sl-m-guardar' }, 'Guardar');
    const m = modal('Se llevó — ' + e.nombre, el('div', { class: 'stack' },
      el('p', { class: 'muted small', text: 'Se descuenta del sueldo de ' + nombreMes(datos.periodo) + '. Cada producto va a precio ' + lis + ' salvo que elijas otro en ese renglón. Podés cargar varios productos.' }),
      lista, bMas,
      el('div', { class: 'form-grid' }, el('div', { class: 'field' }, el('label', { for: 'sl-m-fecha', text: 'Fecha' }), iFecha),
        el('div', { class: 'field' }, el('label', { for: 'sl-m-nota', text: 'Nota' }), iNota)),
      total, bOk, zona));
    agregarFila();
    let guardados = 0;
    bOk.addEventListener('click', conBloqueo(bOk, async () => {
      montar(zona);
      const items = filas.map(f => ({ f, c: leerNum(f.cant.value) }));
      if (items.some(x => !x.f.sel.value)) return montar(zona, aviso('error', 'Elegí el producto en cada renglón (o quitá el que sobra).'));
      if (items.some(x => !(x.c > 0))) return montar(zona, aviso('error', 'Poné la cantidad en cada renglón.'));
      if (items.some(x => typeof precioFila(x.f) !== 'number')) return montar(zona, aviso('error', 'Hay un producto sin ese precio: cambiá Minorista/Mayorista en ese renglón.'));
      if (!FECHA_RE.test(iFecha.value)) return montar(zona, aviso('error', 'Elegí la fecha.'));
      for (const x of items) {
        const campos = { empleado_id: e.empleado_id, periodo: datos.periodo, fecha: iFecha.value, producto_id: Number(x.f.sel.value), cantidad: x.c, lista: x.f.lis.value };
        if (iNota.value.trim()) campos.nota = iNota.value.trim();
        const r = await enviar('sueldos_mercaderia', campos, zona, null);
        if (!r) { if (guardados) montar(zona, aviso('error', 'Se guardaron ' + guardados + ' y falló uno. Los que ya se guardaron se sacaron de la lista: volvé a tocar Guardar para el resto.')); return; }
        guardados += 1; filas.splice(filas.indexOf(x.f), 1); x.f.nodo.remove(); calc();
      }
      terminar(m, { mensaje: guardados === 1 ? 'Se cargó 1 producto.' : 'Se cargaron ' + guardados + ' productos.' });
    }, 'Guardando…'));
  }

  // 06/11: se pueden cargar varios adelantos de una vez (cada uno con su importe, fecha y cuenta). Cada uno sale de su cuenta.
  function abrirAdelanto(e) {
    const ctas = datos.cuentas || [];
    const fechaDef = hoyART() <= finMes(datos.periodo) ? hoyART() : finMes(datos.periodo);
    const filas = [];
    const lista = el('div', { class: 'stack', id: 'sl-a-lista' });
    const total = el('p', { class: 'small', id: 'sl-a-total' });
    const calc = () => { const t = filas.reduce((a, f) => a + (numero(f.imp.value) > 0 ? Math.round(numero(f.imp.value) * 100) : 0), 0); total.textContent = filas.length > 1 && t ? 'Total de adelantos: ' + pesos(t / 100) : ''; };
    const agregarFila = () => {
      const n = filas.length + 1, prev = filas[filas.length - 1];
      const f = { imp: el('input', { class: 'input input-num', id: 'sl-a-imp-' + n, type: 'text', inputmode: 'decimal', placeholder: 'Importe', 'aria-label': 'Importe ' + n }),
        fecha: el('input', { class: 'input', id: 'sl-a-fecha-' + n, type: 'date', value: prev ? prev.fecha.value : fechaDef, max: hoyART(), 'aria-label': 'Fecha ' + n }),
        cta: el('select', { class: 'select', id: 'sl-a-cta-' + n, 'aria-label': 'Cuenta ' + n }, el('option', { value: '', text: '¿De qué cuenta sale?' }), ctas.map(k => el('option', { value: k.cuenta_id, text: k.nombre }))) };
      if (prev) f.cta.value = prev.cta.value;
      const quitar = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'aria-label': 'Quitar' }, 'Quitar');
      f.nodo = el('div', { class: 'row sl-a-fila' }, f.imp, f.fecha, f.cta, quitar);
      quitar.addEventListener('click', () => { if (filas.length === 1) return; filas.splice(filas.indexOf(f), 1); f.nodo.remove(); calc(); });
      f.imp.addEventListener('input', calc);
      filas.push(f); lista.appendChild(f.nodo); f.imp.focus();
    };
    const bMas = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', id: 'sl-a-mas' }, '+ Agregar otro adelanto');
    bMas.addEventListener('click', agregarFila);
    const iNota = el('input', { class: 'input', id: 'sl-a-nota', maxlength: '200', placeholder: 'Nota (opcional)' });
    const zona = el('div', { class: 'stack' });
    const bOk = el('button', { type: 'button', class: 'btn btn-primary', id: 'sl-a-guardar' }, 'Registrar');
    const m = modal('Adelanto — ' + e.nombre, el('div', { class: 'stack' },
      el('p', { class: 'muted small', text: 'La plata sale ahora de la cuenta elegida y se descuenta del sueldo de ' + nombreMes(datos.periodo) + '. Podés cargar varios adelantos.' }),
      lista, bMas,
      el('div', { class: 'field' }, el('label', { for: 'sl-a-nota', text: 'Nota' }), iNota),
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
        const campos = { empleado_id: e.empleado_id, periodo: datos.periodo, fecha: x.f.fecha.value, importe: x.imp, cuenta_financiera_id: x.f.cta.value };
        if (iNota.value.trim()) campos.nota = iNota.value.trim();
        const r = await enviar('sueldos_adelanto', campos, zona, null);
        if (!r) { if (guardados) montar(zona, aviso('error', 'Se guardaron ' + guardados + ' y falló uno. Los que ya se guardaron se sacaron de la lista: volvé a tocar Registrar para el resto.')); return; }
        guardados += 1; filas.splice(filas.indexOf(x.f), 1); x.f.nodo.remove(); calc();
      }
      terminar(m, { mensaje: guardados === 1 ? 'Adelanto registrado.' : 'Se registraron ' + guardados + ' adelantos.' });
    }, 'Registrando…'));
  }

  // 06/11: descuento del sueldo (por un fallo, una rotura, etc.). No sale plata de ninguna cuenta.
  function abrirDescuento(e) {
    const iImp = el('input', { class: 'input input-num', id: 'sl-d-imp', type: 'text', inputmode: 'decimal', placeholder: 'Importe' });
    const iFecha = el('input', { class: 'input', id: 'sl-d-fecha', type: 'date', value: hoyART() <= finMes(datos.periodo) ? hoyART() : finMes(datos.periodo), max: hoyART() });
    const iMot = el('input', { class: 'input', id: 'sl-d-motivo', maxlength: '200', placeholder: 'Ej.: error en la elaboración de bizcochos' });
    const zona = el('div', { class: 'stack' });
    const bOk = el('button', { type: 'button', class: 'btn btn-primary', id: 'sl-d-guardar' }, 'Registrar descuento');
    const m = modal('Descuento — ' + e.nombre, el('div', { class: 'stack' },
      el('p', { class: 'muted small', text: 'Se resta del sueldo de ' + nombreMes(datos.periodo) + '. No sale plata de ninguna cuenta. El motivo sale en el recibo.' }),
      el('div', { class: 'form-grid' }, el('div', { class: 'field' }, el('label', { for: 'sl-d-imp', text: 'Importe' }), iImp),
        el('div', { class: 'field' }, el('label', { for: 'sl-d-fecha', text: 'Fecha' }), iFecha),
        el('div', { class: 'field' }, el('label', { for: 'sl-d-motivo', text: 'Motivo' }), iMot)),
      bOk, zona));
    bOk.addEventListener('click', conBloqueo(bOk, async () => {
      montar(zona);
      const imp = numero(iImp.value);
      if (!(imp > 0)) return montar(zona, aviso('error', 'Poné el importe.'));
      if (!FECHA_RE.test(iFecha.value)) return montar(zona, aviso('error', 'Elegí la fecha.'));
      if (iMot.value.trim().length < 3) return montar(zona, aviso('error', 'Escribí el motivo del descuento.'));
      if (!(await confirmar('Confirmar descuento', 'Descontar ' + pesos(imp) + ' del sueldo de ' + nombreMes(datos.periodo) + ' de ' + e.nombre + '. ¿Confirmás?', 'Descontar'))) return;
      await enviar('sueldos_descuento', { empleado_id: e.empleado_id, periodo: datos.periodo, fecha: iFecha.value, importe: imp, nota: iMot.value.trim() }, zona, (r) => terminar(m, r));
    }, 'Registrando…'));
  }

  // 10/11: rehacer liquidación. Solo si el sueldo todavía no tiene pagos (lo controla el servidor).
  function abrirRehacer(e) {
    const iMot = el('input', { class: 'input', id: 'sl-r-motivo', maxlength: '200', placeholder: 'Ej.: estaba mal el precio de un producto' });
    const zona = el('div', { class: 'stack' });
    const bOk = el('button', { type: 'button', class: 'btn btn-primary', id: 'sl-r-ok' }, 'Rehacer liquidación');
    const m = modal('Rehacer liquidación — ' + e.nombre, el('div', { class: 'stack' },
      el('p', { class: 'muted small', text: 'Se deshace la liquidación de ' + nombreMes(datos.periodo) + ' para poder corregir y volver a liquidar. Solo se puede si el sueldo todavía no se pagó. Los adelantos se mantienen.' }),
      el('div', { class: 'field' }, el('label', { for: 'sl-r-motivo', text: 'Motivo' }), iMot),
      bOk, zona));
    bOk.addEventListener('click', conBloqueo(bOk, async () => {
      montar(zona);
      if (iMot.value.trim().length < 3) return montar(zona, aviso('error', 'Escribí el motivo.'));
      if (!(await confirmar('Rehacer liquidación', 'Se deshace la liquidación de ' + nombreMes(datos.periodo) + ' de ' + e.nombre + '. Después corregí lo que haga falta y tocá Liquidar de nuevo. ¿Confirmás?', 'Rehacer'))) return;
      await enviar('sueldos_desliquidar', { empleado_id: e.empleado_id, periodo: datos.periodo, motivo: iMot.value.trim() }, zona, (r) => terminar(m, r));
    }, 'Procesando…'));
  }

  async function anular(novedadId, txt) {
    const motivo = await pedirMotivo(txt);
    if (!motivo) return;
    const zona = el('div');
    const r = await enviar('sueldos_anular', { novedad_id: novedadId, motivo }, zona);
    if (!r) return montar(avisos, zona.firstChild || aviso('error', 'No se pudo anular.'));
    toast('Anulado.'); cargar();
  }

  function abrirLiquidar(e) {
    const zona = el('div', { class: 'stack', id: 'sl-liq-zona' });
    const m = modal('Liquidar ' + nombreMes(datos.periodo) + ' — ' + e.nombre, zona);
    montar(zona, el('div', { class: 'skeleton' }));
    (async () => {
      const r = await enviar('sueldos_liquidar', { empleado_id: e.empleado_id, periodo: datos.periodo }, zona);
      if (!r) return;
      const cal = r.datos.calculo, t = cal.totales;
      const bOk = el('button', { type: 'button', class: 'btn btn-gold', id: 'sl-liq-confirmar' }, 'Confirmar liquidación');
      const z2 = el('div', { class: 'stack' });
      montar(zona, detalle(cal),
        el('p', { class: 'muted small', text: 'Al confirmar queda como sueldo a pagar de ' + nombreMes(datos.periodo) + ' (' + pesos(t.obligacion) + ', con ' + pesos(t.adelantos) + ' ya adelantados). Después no se puede cambiar desde acá.' }),
        bOk, z2);
      bOk.addEventListener('click', conBloqueo(bOk, async () => {
        montar(z2);
        await enviar('sueldos_liquidar', { empleado_id: e.empleado_id, periodo: datos.periodo, confirmar: true }, z2, (r2) => terminar(m, r2));
      }, 'Liquidando…'));
    })();
  }

  cargar();
}

const finMes = (p) => { const [y, m] = p.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };

function pedirMotivo(txt) {
  return new Promise((resolve) => {
    const i = el('input', { class: 'input', id: 'sl-motivo', maxlength: '200', placeholder: 'Motivo' });
    let listo = false;
    const fin = (v) => { if (listo) return; listo = true; m.cerrar(); resolve(v); };
    const bOk = el('button', { type: 'button', class: 'btn btn-danger', id: 'sl-anular-ok' }, 'Anular');
    bOk.addEventListener('click', () => { const v = i.value.trim(); if (v.length < 3) { i.focus(); return; } fin(v); });
    const m = modal('Anular', el('div', { class: 'stack' }, el('p', { text: txt }), el('div', { class: 'field' }, el('label', { for: 'sl-motivo', text: '¿Por qué se anula?' }), i),
      el('div', { class: 'row' }, bOk, el('button', { type: 'button', class: 'btn btn-ghost', onclick: () => fin(null) }, 'Cancelar'))));
    const obs = new MutationObserver(() => { if (!document.body.contains(m.cuerpo)) { obs.disconnect(); fin(null); } });
    obs.observe(document.body, { childList: true });
  });
}

function detalle(cal) {
  const t = cal.totales;
  const fila = (a, b, fuerte) => el('div', { class: 'row' }, el(fuerte ? 'strong' : 'span', { text: a }), el('span', { class: 'spacer' }), el(fuerte ? 'strong' : 'span', { text: b }));
  return el('div', { class: 'stack small', id: 'sl-detalle' },
    (cal.lineas || []).map(l => fila(l.concepto + ' ' + fnum(l.cantidad) + ' × ' + pesos(l.unitario), pesos(l.importe))),
    fila('Total trabajado', pesos(t.bruto), true),
    (cal.mercaderia || []).map(m => fila('Se llevó ' + ddmm(m.fecha) + ': ' + fnum(m.cantidad) + ' ' + (m.unidad || '') + ' ' + m.producto + conLista(m), '− ' + pesos(m.importe))),
    (cal.descuentos || []).map(a => fila('Descuento ' + ddmm(a.fecha) + ': ' + a.motivo, '− ' + pesos(a.importe))),
    (cal.adelantos || []).map(a => fila('Adelanto ' + ddmm(a.fecha), '− ' + pesos(a.importe))),
    fila('A pagar', pesos(t.a_pagar), true));
}

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function imprimir(e, periodo) {
  const t = e.totales;
  const fila = (a, b, cls) => '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + esc(a) + '</td><td style="text-align:right">' + esc(b) + '</td></tr>';
  const html = '<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Sueldo ' + esc(e.nombre) + '</title><style>body{font-family:system-ui,sans-serif;padding:24px;max-width:520px}h1{font-size:20px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:12px}td{padding:6px 4px;border-bottom:1px solid #ddd}.t td{font-weight:700;border-top:2px solid #333}.m{color:#666;font-size:12px}</style></head><body>'
    + '<h1>Golden — Sueldo ' + esc(nombreMes(periodo)) + '</h1><div>' + esc(e.nombre) + '</div><table>'
    + (e.lineas || []).map(l => fila(l.concepto + ' ' + fnum(l.cantidad) + ' × ' + pesos(l.unitario), pesos(l.importe))).join('')
    + fila('Total trabajado', pesos(t.bruto), 't')
    + (e.mercaderia || []).map(m => fila('Se llevó ' + ddmm(m.fecha) + ': ' + fnum(m.cantidad) + ' ' + (m.unidad || '') + ' ' + m.producto, '− ' + pesos(m.importe))).join('')
    + (e.descuentos || []).map(a => fila('Descuento ' + ddmm(a.fecha) + ': ' + a.motivo, '− ' + pesos(a.importe))).join('')
    + (e.adelantos || []).map(a => fila('Adelanto ' + ddmm(a.fecha), '− ' + pesos(a.importe))).join('')
    + fila('A pagar', pesos(t.a_pagar), 't') + '</table><p class="m">Comprobante interno.</p></body></html>';
  const fr = el('iframe', { title: 'Impresión de sueldo', 'aria-hidden': 'true', class: 'gb-frame' });
  document.body.appendChild(fr);
  const w = fr.contentWindow;
  w.document.open(); w.document.write(html); w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch (err) { toast('No se pudo abrir la impresión.'); } setTimeout(() => fr.remove(), 60000); }, 200);
}
