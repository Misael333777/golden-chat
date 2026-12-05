// Admin Finanzas → Cuentas por pagar → Sueldos → "Cobran por semana" (05/12). Para Clari, Rocío y quien cobre los sábados.
// - La semana va de DOMINGO a SÁBADO (aunque cruce de mes) y se paga el sábado.
// - Por semana se cargan: días trabajados y horas extra, y lo que se llevó (se descuenta a precio minorista salvo que se elija mayorista).
// - A pagar = días × sueldo por día + horas extra × (sueldo por día / 8) − lo que se llevó.
// - "Liquidar y pagar semana": la plata sale de la cuenta elegida (queda como gasto de sueldos) y la semana queda pagada.
//   "Anular pago": el gasto se anula (no se borra) y la semana vuelve a quedar abierta para corregir.
// Estos empleados NO aparecen en "Sueldos del mes". El backend (GOLDEN - Sueldos Semanal PROD) valida y calcula todo.
import * as ops from '../../ops.js';
import { el, montar, aviso, modal, confirmar, conBloqueo, toast } from '../../ui.js';
import { cuentasActivas } from './comun.js';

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
      el('p', { class: 'muted small', text: 'La semana va de domingo a sábado y se paga el sábado. Cargá los días y horas extra, lo que se llevó, y tocá "Liquidar y pagar semana".' }),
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
      el('div', { class: 'card row', id: 'ss-resumen' }, el('span', { text: 'Falta pagar esta semana: ' }), el('span', { class: 'spacer' }), el('strong', { id: 'ss-total', text: pesos(d.total_a_pagar) })),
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
    const pagada = e.estado === 'pagada';
    const b = (txt, cls, fn, id) => { const x = el('button', { type: 'button', class: 'btn btn-sm ' + cls, 'data-emp': e.empleado_id, id }, txt); x.addEventListener('click', fn); return x; };
    const tarifa = e.tarifa ? pesos(e.tarifa.importe) + ' por día · hora extra ' + pesos(e.tarifa.hora_extra) : 'Sin sueldo por día';
    const fila = (a, imp, quitar) => el('div', { class: 'row small' }, el('span', { text: a }), el('span', { class: 'spacer' }), el('span', { text: imp }), quitar);
    const acciones = pagada
      ? [b('Anular pago', 'btn-ghost', () => anularPago(e), 'ss-anular-' + e.empleado_id)]
      : [b('Días y horas', 'btn-primary', () => abrirDias(e), 'ss-dias-' + e.empleado_id), b('Se llevó', 'btn-ghost', () => abrirMercaderia(e), 'ss-merc-' + e.empleado_id),
        b('Liquidar y pagar semana', 'btn-gold', () => abrirPagar(e), 'ss-pagar-' + e.empleado_id)];
    return el('div', { class: 'card stack ss-emp', 'data-emp': e.empleado_id, 'data-estado': e.estado },
      el('div', { class: 'card-head' }, el('h3', { text: e.nombre }), el('span', { class: 'spacer' }),
        pagada ? el('span', { class: 'chip ok', text: 'Pagada ' + ddmm(e.pago && e.pago.fecha) }) : el('span', { class: 'chip warn', text: 'Sin pagar' })),
      el('p', { class: 'muted small', text: tarifa + ' · lo que se lleva va a precio ' + e.lista_mercaderia }),
      el('p', { class: 'small', text: 'Semana: ' + fnum(e.dias) + ' días · ' + fnum(e.horas_extra) + ' h extra' }),
      (e.lineas || []).map(l => fila(l.concepto + ' ' + fnum(l.cantidad) + ' × ' + pesos(l.unitario), pesos(l.importe))),
      (e.mercaderia || []).map(m => fila('Se llevó ' + ddmm(m.fecha) + ': ' + fnum(m.cantidad) + ' ' + m.producto + ' (' + m.lista + ')', '− ' + pesos(m.importe),
        pagada ? null : (() => { const x = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'aria-label': 'Quitar' }, '✕'); x.addEventListener('click', () => quitarMerc(e, m)); return x; })())),
      el('div', { class: 'row' }, el('strong', { text: pagada ? 'Pagado' : 'A pagar' }), el('span', { class: 'spacer' }), el('strong', { class: 'ss-apagar', text: pesos(e.a_pagar) })),
      pagada && e.pago ? el('p', { class: 'muted small', text: 'Salió de ' + e.pago.cuenta + ' el ' + ddmm(e.pago.fecha) + '.' }) : null,
      (e.avisos || []).length ? aviso('info', e.avisos.join(' ')) : null,
      el('div', { class: 'row' }, acciones,
        pagada ? null : el('span', { class: 'spacer' }), pagada ? null : b('Pasar a cobro por mes', 'btn-ghost', () => pasarAMes(e), 'ss-mes-' + e.empleado_id)));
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

  function abrirDias(e) {
    const iD = el('input', { class: 'input input-num', id: 'ss-d', type: 'text', inputmode: 'decimal', value: e.dias ? fnum(e.dias) : '' });
    const iH = el('input', { class: 'input input-num', id: 'ss-h', type: 'text', inputmode: 'decimal', value: e.horas_extra ? fnum(e.horas_extra) : '' });
    const zona = el('div', { class: 'stack' });
    const bOk = el('button', { type: 'button', class: 'btn btn-primary', id: 'ss-dias-guardar' }, 'Guardar');
    const m = modal('Días y horas — ' + e.nombre, el('div', { class: 'stack' },
      el('p', { class: 'muted small', text: 'Semana del domingo ' + ddmm(datos.semana.desde) + ' al sábado ' + ddmm(datos.semana.hasta) + '. Se puede poner medio día (0,5). Horas extra: las que pasan de las 8 horas, sumadas en la semana.' }),
      el('div', { class: 'form-grid' }, el('div', { class: 'field' }, el('label', { for: 'ss-d', text: 'Días trabajados' }), iD),
        el('div', { class: 'field' }, el('label', { for: 'ss-h', text: 'Horas extra' }), iH)),
      bOk, zona));
    bOk.addEventListener('click', conBloqueo(bOk, async () => {
      montar(zona);
      const d = leerNum(iD.value), h = leerNum(iH.value);
      if (!Number.isFinite(d) || d < 0 || d > 7) return montar(zona, aviso('error', 'Los días tienen que ser entre 0 y 7.'));
      if (Math.round(d * 2) !== d * 2) return montar(zona, aviso('error', 'Los días van enteros o con medio día (0,5).'));
      if (!Number.isFinite(h) || h < 0) return montar(zona, aviso('error', 'Revisá las horas extra.'));
      await enviar('semanal_guardar', { empleado_id: e.empleado_id, semana_desde: sem(), dias: d, horas_extra: Math.round(h * 100) / 100 }, zona, (r) => terminar(m, r));
    }, 'Guardando…'));
    iD.focus();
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
      const quitar = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'aria-label': 'Quitar' }, '✕');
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

  async function abrirPagar(e) {
    const zona = el('div', { class: 'stack', id: 'ss-pagar-zona' });
    const m = modal('Liquidar y pagar semana — ' + e.nombre, zona);
    montar(zona, el('div', { class: 'skeleton' }));
    const ctas = await cuentasActivas(ctx);
    if (!ctas) return m.cerrar();
    const sC = el('select', { class: 'select', id: 'ss-cuenta' }, el('option', { value: '', text: '¿De qué cuenta sale la plata?' }), ctas.map(k => el('option', { value: k.cuenta_id, text: k.nombre + ' · ' + pesos(k.saldo) })));
    const iF = el('input', { class: 'input', id: 'ss-fecha', type: 'date', value: hoyART(), max: hoyART() });
    const det = el('div', { class: 'stack' });
    const z2 = el('div', { class: 'stack' });
    const bVer = el('button', { type: 'button', class: 'btn btn-primary', id: 'ss-ver' }, 'Ver cuánto es');
    montar(zona, el('p', { class: 'muted small', text: 'Semana del domingo ' + ddmm(datos.semana.desde) + ' al sábado ' + ddmm(datos.semana.hasta) + '.' }),
      el('div', { class: 'form-grid' }, el('div', { class: 'field' }, el('label', { for: 'ss-cuenta', text: 'Cuenta' }), sC),
        el('div', { class: 'field' }, el('label', { for: 'ss-fecha', text: 'Fecha del pago' }), iF)),
      bVer, det, z2);
    bVer.addEventListener('click', conBloqueo(bVer, async () => {
      montar(det); montar(z2);
      if (!sC.value) return montar(z2, aviso('error', 'Elegí de qué cuenta sale la plata.'));
      if (!FECHA_RE.test(iF.value)) return montar(z2, aviso('error', 'Elegí la fecha.'));
      const campos = { empleado_id: e.empleado_id, semana_desde: sem(), cuenta_financiera_id: sC.value, fecha: iF.value };
      const r = await enviar('previsualizar_semanal_pagar', campos, z2);
      if (!r) return;
      const p = r.datos;
      const fila = (a, b, fuerte) => el('div', { class: 'row' }, el(fuerte ? 'strong' : 'span', { text: a }), el('span', { class: 'spacer' }), el(fuerte ? 'strong' : 'span', { text: b }));
      const bOk = el('button', { type: 'button', class: 'btn btn-gold', id: 'ss-confirmar' }, 'Confirmar pago de ' + pesos(p.a_pagar));
      montar(det, el('div', { class: 'stack small', id: 'ss-detalle' },
        (p.lineas || []).map(l => fila(l.concepto + ' ' + fnum(l.cantidad) + ' × ' + pesos(l.unitario), pesos(l.importe))),
        fila('Total trabajado', pesos(p.bruto), true),
        (p.mercaderia || []).map(x => fila('Se llevó ' + ddmm(x.fecha) + ': ' + fnum(x.cantidad) + ' ' + x.producto, '− ' + pesos(x.importe))),
        fila('A pagar', pesos(p.a_pagar), true),
        el('p', { class: 'muted', text: 'Sale de ' + p.cuenta + ' (queda en ' + pesos(p.saldo_cuenta_proyectado) + ').' }),
        p.advertencia ? aviso('info', p.advertencia) : null),
        bOk);
      bOk.addEventListener('click', conBloqueo(bOk, async () => {
        montar(z2);
        await enviar('semanal_pagar', campos, z2, (r2) => terminar(m, r2));
      }, 'Pagando…'));
    }, 'Calculando…'));
  }

  async function anularPago(e) {
    const iMot = el('input', { class: 'input', id: 'ss-a-motivo', maxlength: '200', placeholder: 'Ej.: estaban mal los días' });
    const zona = el('div', { class: 'stack' });
    const bOk = el('button', { type: 'button', class: 'btn btn-danger', id: 'ss-a-ok' }, 'Anular pago');
    const m = modal('Anular pago — ' + e.nombre, el('div', { class: 'stack' },
      el('p', { class: 'muted small', text: 'El pago de ' + pesos(e.a_pagar) + ' se anula: la plata vuelve a la cuenta y la semana queda abierta para corregir y volver a pagar.' }),
      el('div', { class: 'field' }, el('label', { for: 'ss-a-motivo', text: 'Motivo' }), iMot), bOk, zona));
    bOk.addEventListener('click', conBloqueo(bOk, async () => {
      montar(zona);
      if (iMot.value.trim().length < 3) return montar(zona, aviso('error', 'Escribí el motivo.'));
      await enviar('semanal_anular_pago', { empleado_id: e.empleado_id, semana_desde: sem(), motivo: iMot.value.trim() }, zona, (r) => terminar(m, r));
    }, 'Anulando…'));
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
