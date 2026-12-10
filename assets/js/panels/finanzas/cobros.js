// Admin Finanzas → Cobros (07/12, pedido del usuario). Reemplaza el cobro de a uno:
// - "Del día": la boleta de cada cliente que paga por día (lo que se le entregó, extras y devoluciones). Si falta algo, se carga ahí mismo.
// - "De la semana": los que pagan por semana; se cobra el domingo, con la boleta de los 7 días (cada día se abre para ver el detalle).
// Después se tilda quién pagó (el importe viene puesto y se puede cambiar) y se guarda todo junto: un registrar_cobro por cliente,
// el mismo de siempre (baja la deuda y entra la plata a la cuenta). Lo que no se tilda queda debiendo.
// Lectura: cobros_ver (GOLDEN - Cobros PROD; misma cuenta que la Boleta). Extras y devoluciones: las mismas pantallas de Admin General.
import { el, montar, aviso, conBloqueo, toast, confirmar, modal } from '../../ui.js';
import * as ops from '../../ops.js';
import { llamar } from '../../api.js';
import { pesos, cabecera, vacio, leer, numero, hoyART, cuentasActivas, opcionesCuentas, TIPO, avisoFin } from './comun.js';
import { filasDia, diaTxt, htmlBoleta, cssEnPagina } from './boleta.js';
import { nuevoCobro } from './dinero.js';
import { abrirCrearExtra, cargarApoyo } from '../admin/pedidos.js';
import { abrirDevolucion } from '../admin/devoluciones.js';
import { avisoSinConfirmar } from '../admin/personas.js';

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const sumarDias = (f, n) => new Date(Date.parse(f + 'T12:00:00Z') + n * 86400e3).toISOString().slice(0, 10);
const domingoAnterior = (f) => sumarDias(f, -new Date(f + 'T12:00:00Z').getUTCDay()); // el domingo de esa semana (hoy si es domingo)
const espera = (ms) => new Promise(r => setTimeout(r, ms));
const r2 = (v) => Math.round(v * 100) / 100;
const estado = { modo: 'dia', fecha: null };

// Extras y devoluciones se cargan con las pantallas de Admin General (las chicas de admin tienen los dos paneles).
export function ctxAdminGeneral(ctx) {
  const base = (t) => Object.assign({}, ctx.base(t), { panel_activo: 'admin_general' });
  return Object.assign({}, ctx, { base, pedir: async (t, accion, campos) => llamar(Object.assign({}, base(t), { accion }, campos || {})) });
}

// + Extra para un cliente (formulario de Admin General con el cliente ya elegido).
async function abrirExtraPara(ctx, pid, roles, fecha, alExito) {
  const ag = ctxAdminGeneral(ctx);
  const apoyo = await cargarApoyo(ag);
  if (!apoyo.personas || !apoyo.productos) return toast('No pudimos abrir el formulario de extras. Revisá que tengas el panel Admin General.');
  const persona = apoyo.personas.find(p => p.persona_id === pid);
  if (!persona) return toast('No encontramos al cliente en Admin General.');
  abrirCrearExtra(ag, apoyo, { persona, rol: (roles || []).includes('repartidor') && !(roles || []).includes('cliente') ? 'repartidor' : 'cliente', fecha }, async () => { await alExito(); });
}

// Una fila de la boleta, igual que en la Boleta (mismas etiquetas EXTRA / DEVOLUCIÓN).
const filaBoleta = (f) => el('div', { class: 'gb-ln' },
  el('div', null, f.tag ? el('span', { class: 'gb-tag ' + f.tagCls, text: f.tag }) : null, el('b', { text: f.nom }), f.sub ? el('small', { text: f.sub }) : null),
  el('span', { class: f.cls, text: f.val }));
const marcaDia = (x) => { const t = (x.items || []).map(i => i.tipo); const e = t.includes('extra'), d = t.includes('devolucion'); return e && d ? 'extra y devolución' : e ? 'extra' : d ? 'devolución' : ''; };

export function vistaCobrosBoletas(ctx, cont) {
  if (!estado.fecha) estado.fecha = hoyART();
  const bDia = el('button', { type: 'button', class: 'btn btn-sm', id: 'cb-tab-dia' }, 'Del día');
  const bSem = el('button', { type: 'button', class: 'btn btn-sm', id: 'cb-tab-semana' }, 'De la semana (domingo)');
  const iFec = el('input', { class: 'input', type: 'date', id: 'cb-fecha', max: hoyART() });
  const ayuda = el('p', { class: 'muted small', id: 'cb-ayuda' });
  const zona = el('div', { class: 'stack', id: 'cb-lista', 'data-estado': 'cargando' });
  const bIng = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', id: 'cb-ingreso-vario' }, '+ Ingresos varios');
  bIng.addEventListener('click', () => ingresoVario(ctx));
  montar(cont, cabecera('Cobros', 'Revisá la boleta de cada cliente, cargá lo que falte y tildá quién pagó.', bIng),
    el('div', { class: 'card stack' },
      el('div', { class: 'row cb-barra' }, el('div', { class: 'row cb-tabs', role: 'tablist' }, bDia, bSem), el('span', { class: 'spacer' }),
        el('label', { class: 'row small', for: 'cb-fecha' }, el('span', { id: 'cb-fecha-txt' }), iFec)),
      ayuda),
    zona);
  const pintarBarra = () => {
    bDia.className = 'btn btn-sm ' + (estado.modo === 'dia' ? 'btn-gold' : 'btn-ghost'); bDia.setAttribute('aria-pressed', String(estado.modo === 'dia'));
    bSem.className = 'btn btn-sm ' + (estado.modo === 'semana' ? 'btn-gold' : 'btn-ghost'); bSem.setAttribute('aria-pressed', String(estado.modo === 'semana'));
    document.getElementById('cb-fecha-txt').textContent = estado.modo === 'dia' ? 'Día' : 'Domingo de cobro';
    iFec.value = estado.fecha;
    ayuda.textContent = estado.modo === 'dia'
      ? 'Clientes que pagan por día y recibieron algo ese día. Si falta un extra o una devolución, cargalo en su boleta. Después tildá si pagó: si pagó otro monto, cambialo. El que no se tilda queda debiendo.'
      : 'Clientes que pagan por semana: la boleta de los 7 días que terminan en el domingo elegido. Tocá un día para ver el detalle. Después tildá si pagó.';
  };
  const cargar = () => { pintarBarra(); pintarCobros(ctx, zona, cargar); };
  bDia.addEventListener('click', () => { estado.modo = 'dia'; cargar(); });
  bSem.addEventListener('click', () => { estado.modo = 'semana'; estado.fecha = domingoAnterior(estado.fecha); cargar(); });
  iFec.addEventListener('change', () => { if (!FECHA_RE.test(iFec.value) || iFec.value > hoyART()) return; estado.fecha = estado.modo === 'semana' ? domingoAnterior(iFec.value) : iFec.value; cargar(); });
  cargar();
}

// 08/12 (pedido del usuario): "Ingresos varios" = plata de clientes de una vez que no están en el sistema.
// Entra directo a la caja y cuenta como ingreso del mes. No es de ningún cliente ni genera deuda.
async function ingresoVario(ctx) {
  const cuentas = await cuentasActivas(ctx); if (!cuentas) return;
  if (!cuentas.length) return toast('No hay una cuenta activa donde entre la plata.');
  const iCon = el('input', { class: 'input', id: 'iv-concepto', maxlength: '120', autocomplete: 'off', placeholder: 'Ej: venta de mostrador, 3 kg de pan' });
  const iImp = el('input', { class: 'input', id: 'iv-importe', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'Ej: 6000' });
  const iFec = el('input', { class: 'input', id: 'iv-fecha', type: 'date', max: hoyART() }); iFec.value = hoyART();
  iFec.min = sumarDias(hoyART(), -60);
  const sCta = cuentas.length > 1 ? el('select', { class: 'select', id: 'iv-cuenta' }, opcionesCuentas(cuentas).map(([v, t]) => el('option', { value: v, text: t }))) : null;
  const avisos = el('div', { class: 'stack', id: 'iv-avisos' });
  const bOk = el('button', { type: 'button', class: 'btn btn-gold', id: 'iv-guardar' }, 'Guardar ingreso');
  const campoIv = (id, label, input) => el('div', { class: 'field' }, el('label', { for: id, text: label }), input);
  const m = modal('Ingresos varios', el('div', { class: 'stack' },
    el('p', { class: 'muted small', text: 'Para lo que pagan clientes de una vez que no están en el sistema. Entra directo a la caja.' }),
    campoIv('iv-concepto', '¿De qué es?', iCon),
    el('div', { class: 'form-grid two' }, campoIv('iv-importe', 'Importe', iImp), campoIv('iv-fecha', 'Fecha', iFec)),
    sCta ? campoIv('iv-cuenta', 'Entra en', sCta) : el('p', { class: 'small', text: 'Entra en ' + cuentas[0].nombre }),
    avisos, el('div', { class: 'row' }, el('span', { class: 'spacer' }), bOk)));
  let campos = null;
  bOk.addEventListener('click', conBloqueo(bOk, async () => {
    montar(avisos);
    const concepto = iCon.value.trim(), imp = numero(iImp.value);
    if (concepto.length < 2) return montar(avisos, aviso('error', 'Escribí de qué es la plata.'));
    if (!(imp > 0)) return montar(avisos, aviso('error', 'Ingresá un importe mayor a 0.'));
    if (!FECHA_RE.test(iFec.value) || iFec.value > hoyART() || iFec.value < iFec.min) return montar(avisos, aviso('error', 'La fecha puede ser de hoy o de hasta 60 días atrás.'));
    const nuevos = { concepto, importe: imp, fecha: iFec.value, cuenta_id: sCta ? sCta.value : cuentas[0].cuenta_id };
    if (!campos || JSON.stringify(campos) !== JSON.stringify(nuevos)) campos = nuevos; // mismos datos = mismo reintento (no se duplica)
    const res = await ops.ejecutar(ctx.base(TIPO), 'cobros_ingreso_vario', campos);
    if (res.sinConfirmar) return montar(avisos, avisoSinConfirmar(res.falla, res.operacion_id, () => bOk.click(), () => ops.descartar('cobros_ingreso_vario', campos)));
    if (ctx.revisarFinSesion(res.r)) return m.cerrar();
    if (!res.r.success) return montar(avisos, avisoFin(res.r));
    m.cerrar();
    toast(res.r.codigo === 'OPERACION_YA_PROCESADA' ? 'Ese ingreso ya estaba cargado.' : 'Listo: ingreso de ' + pesos(imp) + ' cargado.');
  }, 'Guardando…'));
}

async function pintarCobros(ctx, zona, recargar) {
  zona.dataset.estado = 'cargando';
  montar(zona, el('p', { class: 'muted small', text: 'Cargando boletas…' }));
  const cuentas = await cuentasActivas(ctx);
  leer(ctx, zona, 'cobros_ver', { modo: estado.modo, fecha: estado.fecha }, (d) => {
    // Un día sin cargo en la cuenta y sin extras ni devoluciones no se cobra (p. ej. el pan que se lleva el local sin cargo).
    const lista = (d.clientes || []).filter(c => c.error || estado.modo === 'semana' || (c.dias || []).some(x => x.fecha === estado.fecha && (x.cargado || (x.items || []).length)));
    if (!lista.length) return montar(zona, vacio(estado.modo === 'dia' ? 'No hay clientes para cobrar ese día.' : 'No hay clientes que paguen por semana. Se marcan en la ficha de cada cliente (Cuentas por cobrar).'));
    const filas = lista.map(c => tarjeta(ctx, c, recargar));
    const sCta = cuentas && cuentas.length > 1 ? el('select', { class: 'select', id: 'cb-cuenta', 'aria-label': 'Entra en la cuenta' }, opcionesCuentas(cuentas).map(([v, t]) => el('option', { value: v, text: t }))) : null;
    const resumen = el('span', { class: 'small', id: 'cb-resumen' });
    const bGuardar = el('button', { type: 'button', class: 'btn btn-gold', id: 'cb-guardar' }, 'Guardar cobros');
    const avisos = el('div', { class: 'stack', id: 'cb-avisos' });
    const actualizar = () => {
      const m = filas.filter(f => f.tildado());
      const tot = r2(m.reduce((a, f) => a + (f.importe() || 0), 0));
      resumen.textContent = m.length ? (m.length === 1 ? '1 cliente tildado' : m.length + ' clientes tildados') + ' · ' + pesos(tot) : 'Ningún cliente tildado. Los que no se tildan quedan debiendo.';
      bGuardar.textContent = m.length ? 'Guardar ' + (m.length === 1 ? '1 cobro' : m.length + ' cobros') : 'Guardar cobros';
    };
    filas.forEach(f => f.alCambiar(actualizar));
    actualizar();
    const hechos = new Set(); // clientes ya registrados en este guardado: un reintento no los vuelve a mandar
    bGuardar.addEventListener('click', conBloqueo(bGuardar, async () => {
      montar(avisos);
      // 09/12: un cliente que no debía nada (total $0) y quedó tildado con $0 no es un cobro: se destilda solo, sin error.
      const sinDeuda = filas.filter(f => f.tildado() && !(f.importe() > 0) && !(f.total > 0));
      sinDeuda.forEach(f => f.destildar());
      const m = filas.filter(f => f.tildado());
      if (!m.length) return montar(avisos, aviso(sinDeuda.length ? 'info' : 'error', sinDeuda.length ? (sinDeuda.map(f => f.nombre).join(', ') + ': no debían nada, no hace falta cobrarles.') : 'Tildá al menos un cliente que pagó.'));
      const malos = m.filter(f => !(f.importe() > 0));
      if (malos.length) return montar(avisos, aviso('error', 'Revisá el importe de ' + malos.map(f => f.nombre).join(', ') + ': tiene que ser mayor a 0.'));
      const cuenta = sCta ? sCta.value : (cuentas && cuentas[0] ? cuentas[0].cuenta_id : null);
      if (!cuenta) return montar(avisos, aviso('error', 'No hay una cuenta activa donde entre la plata.'));
      const fecha = estado.fecha > hoyART() ? hoyART() : estado.fecha;
      const tot = r2(m.reduce((a, f) => a + f.importe(), 0));
      if (!(await confirmar('Guardar cobros', 'Se registran ' + (m.length === 1 ? '1 cobro' : m.length + ' cobros') + ' por ' + pesos(tot) + ' con fecha ' + diaTxt(fecha) + '. ¿Confirmás?', 'Guardar'))) return;
      for (const f of m) {
        if (hechos.has(f.persona_id)) continue;
        const campos = { persona_id: f.persona_id, importe: f.importe(), cuenta_financiera_id: cuenta, fecha_cobro: fecha };
        let res;
        for (let intento = 0; ; intento++) {
          res = await ops.ejecutar(ctx.base(TIPO), 'registrar_cobro', campos);
          if (!zona.isConnected) return;
          if (res.r && res.r.codigo === 'OPERACION_EN_CURSO' && intento < 3) { await espera(1200 * (intento + 1)); continue; }
          break;
        }
        if (res.sinConfirmar) return montar(avisos, el('p', { class: 'notice error', text: 'Se cortó la conexión al guardar el cobro de ' + f.nombre + '. Tocá Guardar de nuevo: los que ya quedaron no se repiten.' }), avisoSinConfirmar(res.falla, res.operacion_id, () => bGuardar.click(), () => ops.descartar('registrar_cobro', campos)));
        if (ctx.revisarFinSesion(res.r)) return;
        if (!res.r.success) return montar(avisos, el('div', { class: 'stack' }, el('p', { class: 'notice error', text: (hechos.size ? 'Se guardaron ' + hechos.size + '. ' : '') + 'El cobro de ' + f.nombre + ' dio error: corregilo y tocá Guardar de nuevo (los que ya quedaron no se repiten).' }), avisoFin(res.r)));
        hechos.add(f.persona_id); f.marcarHecho();
      }
      toast('Listo: ' + (hechos.size === 1 ? '1 cobro guardado.' : hechos.size + ' cobros guardados.'));
      await recargar();
    }, 'Guardando…'));
    montar(zona,
      el('div', { class: 'cb-grid' }, filas.map(f => f.nodo)),
      el('div', { class: 'card stack cb-pie' },
        el('div', { class: 'row' }, sCta ? el('label', { class: 'row small', for: 'cb-cuenta' }, el('span', { text: 'Entra en' }), sCta) : el('span', { class: 'small', text: 'Entra en ' + (cuentas && cuentas[0] ? cuentas[0].nombre : '—') }),
          el('span', { class: 'spacer' }), resumen, bGuardar),
        avisos));
  });
}

function tarjeta(ctx, c, recargar) {
  const nombre = c.nombre || 'Cliente';
  if (c.error) return { nodo: el('div', { class: 'card stack cb-card' }, el('strong', { text: nombre }), aviso('error', 'No se pudo armar la boleta de este cliente. Revisala desde Cuentas por cobrar.')), tildado: () => false, importe: () => 0, alCambiar: () => {}, marcarHecho: () => {}, nombre, persona_id: c.persona_id };
  const total = r2(c.total_a_pagar || 0);
  const dias = (c.dias || []).filter(x => estado.modo === 'semana' || x.fecha === estado.fecha);
  const bloquesDia = dias.map(x => {
    const head = [el('span', { text: diaTxt(x.fecha) }), marcaDia(x) ? el('span', { class: 'cb-marca', text: marcaDia(x) }) : null, el('b', { text: x.importe === null ? 'A confirmar' : pesos(x.importe) })];
    const cuerpo = filasDia(x).map(filaBoleta);
    if (estado.modo === 'semana') return el('details', { class: 'gb-dia cb-dia' }, el('summary', null, ...head), ...cuerpo);
    return el('section', { class: 'gb-dia' }, el('header', null, ...head), ...cuerpo);
  });
  const ant = r2(c.saldo_anterior || 0);
  const pag = r2((c.pagos_periodo || 0) + (c.ajustes_periodo || 0));
  const extrasPend = (c.extras_sin_confirmar || []).length;
  const chk = el('input', { type: 'checkbox', id: 'cb-pago-' + c.persona_id, class: 'cb-check' });
  const iImp = el('input', { class: 'input input-num cb-importe', id: 'cb-imp-' + c.persona_id, inputmode: 'decimal', 'aria-label': 'Importe que pagó ' + nombre, value: String(Math.max(total, 0)) });
  const dif = el('p', { class: 'small cb-dif', 'aria-live': 'polite' });
  const card = el('div', { class: 'card stack cb-card', 'data-persona': c.persona_id });
  let cb = () => {};
  const pintar = () => {
    const v = numero(iImp.value);
    card.classList.toggle('cb-tildado', chk.checked);
    const d = typeof v === 'number' ? r2(total - v) : null;
    dif.textContent = !chk.checked || d === null || d === 0 ? '' : (d > 0 ? 'Queda debiendo ' + pesos(d) : 'Le queda ' + pesos(-d) + ' a favor');
    dif.className = 'small cb-dif ' + (d > 0 ? 'cb-debe' : 'cb-favor');
    cb();
  };
  chk.addEventListener('change', pintar);
  iImp.addEventListener('input', () => { if (!chk.checked && iImp.value.trim()) chk.checked = true; pintar(); });
  const fechaCarga = estado.modo === 'dia' ? estado.fecha : (dias.length ? dias[dias.length - 1].fecha : estado.fecha);
  const bExtra = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'data-accion': 'extra' }, '+ Extra');
  bExtra.addEventListener('click', conBloqueo(bExtra, () => abrirExtraPara(ctx, c.persona_id, c.roles, fechaCarga, recargar), 'Abriendo…'));
  const bDev = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'data-accion': 'devolucion' }, '+ Devolución');
  bDev.addEventListener('click', () => abrirDevolucion(ctxAdminGeneral(ctx), { pid: c.persona_id, nombre, fecha: fechaCarga }, async () => { await recargar(); }));
  montar(card,
    el('div', { class: 'row cb-card-head' }, el('strong', { class: 'cb-nombre', text: nombre }), el('span', { class: 'spacer' }), el('span', { class: 'cb-forma', text: c.forma_pago === 'semana' ? 'Paga por semana' : 'Paga por día' })),
    ant !== 0 ? el('div', { class: 'gb-dl cb-ant ' + (ant > 0 ? 'cb-debe' : 'cb-favor') }, el('span', { text: ant > 0 ? 'Debía de antes' : 'A favor de antes' }), el('span', { text: pesos(Math.abs(ant)) })) : null,
    dias.length ? el('div', { class: 'stack cb-dias' }, bloquesDia) : el('p', { class: 'muted small', text: 'Sin pedidos en estas fechas.' }),
    pag !== 0 ? el('div', { class: 'gb-dl cb-pag' }, el('span', { text: pag < 0 ? 'Ya pagó / descuentos en estas fechas' : 'Ajustes en estas fechas' }), el('span', { text: (pag < 0 ? '− ' : '+ ') + pesos(Math.abs(pag)) })) : null,
    extrasPend ? el('p', { class: 'small cb-debe', text: 'Tiene ' + extrasPend + (extrasPend === 1 ? ' extra' : ' extras') + ' sin sumar a la cuenta: revisalo en Extras antes de cobrar.' }) : null,
    el('div', { class: 'gb-dl cb-total' }, el('b', { text: total < 0 ? 'Tiene a favor' : (total === 0 ? 'No debe nada' : 'Total a cobrar') }), el('b', { text: pesos(Math.abs(total)) })),
    el('div', { class: 'row' }, bExtra, bDev),
    // 09/12 (pedido de la usuaria): un cliente en $0 (o con saldo a favor) no se puede tildar: no hay nada que cobrarle.
    total > 0 ? el('div', { class: 'row cb-pago' }, chk, el('label', { for: chk.id, class: 'cb-pago-lbl', text: 'Pagó' }), el('span', { class: 'spacer' }), el('span', { class: 'small', text: '$' }), iImp)
      : el('p', { class: 'small cb-favor cb-sin-deuda', text: total === 0 ? 'Está al día: no hay nada para cobrar.' : 'Tiene saldo a favor: no hay nada para cobrar.' }),
    dif);
  return { nodo: card, persona_id: c.persona_id, nombre, total, tildado: () => chk.checked, importe: () => numero(iImp.value), destildar: () => { chk.checked = false; pintar(); },
    alCambiar: (f) => { cb = f; }, marcarHecho: () => { chk.disabled = true; iImp.disabled = true; card.classList.add('cb-hecho'); } };
}

// ---------- Ficha del cliente (Cuentas por cobrar) ----------
// Registrar cobro: primero la boleta desde el último pago (con + Extra / + Devolución), después el cobro con el total ya puesto.
export function cobrarConBoleta(ctx, quien, desde, alTerminar) {
  cssEnPagina();
  const hoy = hoyART(), min = sumarDias(hoy, -30);
  const fd = FECHA_RE.test(desde || '') ? (desde < min ? min : (desde > hoy ? hoy : desde)) : hoy;
  const zona = el('div', { class: 'stack', id: 'cbf-boleta' });
  const pie = el('div', { class: 'row', id: 'cbf-acciones' });
  const m = modal('Registrar cobro — ' + quien.nombre, el('div', { class: 'stack' },
    el('p', { class: 'muted small', text: 'Paso 1 de 2: revisá la boleta desde el ' + diaTxt(fd) + '. Si falta un extra o una devolución, cargalo acá. Después tocá "Está bien, cobrar".' }), zona, pie));
  let total = 0;
  const cargar = async () => {
    montar(zona, el('p', { class: 'muted small', text: 'Armando la boleta…' })); montar(pie);
    const res = await ctx.pedir(TIPO, 'boleta_persona', { persona_id: quien.persona_id, fecha_desde: fd, fecha_hasta: hoy });
    if (!zona.isConnected) return;
    if (res.falla) return montar(zona, aviso('error', 'No pudimos armar la boleta. Reintentá.'));
    if (ctx.revisarFinSesion(res.r)) return m.cerrar();
    if (!res.r.success) return montar(zona, avisoFin(res.r));
    total = r2(res.r.datos.total_a_pagar || 0);
    const vista = el('div', { id: 'cbf-vista' }); vista.innerHTML = htmlBoleta(res.r.datos); // todo el texto va escapado en htmlBoleta
    montar(zona, vista);
    const bEx = el('button', { type: 'button', class: 'btn btn-ghost', id: 'cbf-extra' }, '+ Extra');
    bEx.addEventListener('click', conBloqueo(bEx, () => abrirExtraPara(ctx, quien.persona_id, quien.roles, hoy, cargar), 'Abriendo…'));
    const bDv = el('button', { type: 'button', class: 'btn btn-ghost', id: 'cbf-devolucion' }, '+ Devolución');
    bDv.addEventListener('click', () => abrirDevolucion(ctxAdminGeneral(ctx), { pid: quien.persona_id, nombre: quien.nombre, fecha: hoy }, cargar));
    const bOk = el('button', { type: 'button', class: 'btn btn-gold', id: 'cbf-ok' }, 'Está bien, cobrar');
    bOk.addEventListener('click', () => { m.cerrar(); nuevoCobro(ctx, quien, alTerminar, Math.max(total, 0) || undefined); });
    montar(pie, bEx, bDv, el('span', { class: 'spacer' }), bOk);
  };
  cargar();
  return m;
}

// Forma de pago del cliente (por día / por semana). Se guarda al cambiarla.
export function campoFormaPago(ctx, pid) {
  const s = el('select', { class: 'select', id: 'cc-forma-pago', 'aria-label': 'Forma de pago', disabled: true },
    el('option', { value: 'dia', text: 'Paga por día' }), el('option', { value: 'semana', text: 'Paga por semana (domingo)' }));
  const nota = el('span', { class: 'small muted', id: 'cc-forma-nota', 'aria-live': 'polite' });
  (async () => {
    const res = await ctx.pedir(TIPO, 'cobros_formas', {});
    if (!s.isConnected) return;
    const f = res.r && res.r.success && res.r.datos ? (res.r.datos.formas || []).find(x => x.persona_id === pid) : null;
    if (!f) { nota.textContent = 'No se pudo leer la forma de pago.'; return; }
    s.value = f.forma_pago; s.disabled = false; let actual = f.forma_pago;
    s.addEventListener('change', async () => {
      s.disabled = true; nota.textContent = 'Guardando…';
      const r = await ops.ejecutar(ctx.base(TIPO), 'cobros_forma_pago', { persona_id: pid, forma_pago: s.value });
      s.disabled = false;
      if (r.r && r.r.success) { actual = s.value; nota.textContent = ''; toast(r.r.mensaje || 'Forma de pago guardada.'); }
      else { s.value = actual; nota.textContent = r.r ? (r.r.mensaje || 'No se pudo guardar.') : 'No pudimos conectar. Reintentá.'; }
    });
  })();
  return el('div', { class: 'row', id: 'cc-forma' }, el('label', { for: 'cc-forma-pago', class: 'small', text: 'Cómo paga' }), s, nota);
}
