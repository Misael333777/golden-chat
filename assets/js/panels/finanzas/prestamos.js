// Admin Finanzas → Préstamos (04/12). Backend: GOLDEN - Prestamos PROD (vía Web API, acciones prestamos / prestamo / *_prestamo).
// - 'tomado': la empresa pidió plata (Cuentas por pagar → Préstamos). 'otorgado': la empresa prestó (Cuentas por cobrar → Préstamos).
// - Cuenta simple: interés = monto × %; total = monto + interés; cuota = total ÷ cuotas (la última ajusta el redondeo). La hace el backend.
// - Nuevo: la plata entra/sale de la cuenta elegida (no es ingreso ni gasto). Anterior: no mueve plata; las cuotas ya pagadas quedan marcadas.
// - Cada cuota se paga/cobra entera y en orden; solo el interés cuenta como gasto (recibido) o ingreso (otorgado).
import { el, montar, aviso, conBloqueo } from '../../ui.js';
import { pesos, fmtFecha, tile, cabecera, tabla, vacio, leer, operacion, campo, entrada, importeInput, fechaInput, textoArea, selector, numero, texto,
  conOpcionales, resumenOp, filaDato, cuentasActivas, opcionesCuentas, hoyART } from './comun.js';

const PRE = /^PRE-[0-9A-F]{16}$/;
const ESTADO = { vigente: ['Vigente', 'warn'], cancelado: ['Terminado', 'ok'], anulado: ['Anulado', 'off'] };
const chip = (e) => el('span', { class: 'chip ' + ((ESTADO[e] || [])[1] || ''), 'data-estado-prestamo': e, text: (ESTADO[e] || [e])[0] });
const CUOTA_TXT = { pagada: 'Pagada', pagada_antes: 'Pagada antes del sistema', vencida: 'Vencida', pendiente: 'Pendiente' };
const menos30 = () => new Date(Date.parse(hoyART() + 'T00:00:00Z') - 30 * 86400e3).toISOString().slice(0, 10);

// Textos según quién presta: tomado = la empresa debe; otorgado = le deben a la empresa.
const T = {
  tomado: { base: '#/finanzas/pagar', lista: '#/finanzas/pagar/prestamos', ficha: '#/finanzas/pagar/prestamo/', quien: 'Quién prestó la plata', contra: 'Prestó',
    cuenta: 'Cuenta donde entró la plata', falta: 'Falta pagar', hecho: 'Pagado', accion: 'Pagar cuota', cuentaCuota: 'Sale de la cuenta', verbo: 'pagar',
    titulo: 'Préstamos recibidos', sub: 'Plata que le prestaron a Golden. Cada cuota se paga desde una cuenta; solo el interés cuenta como gasto.',
    vacio: 'No hay préstamos recibidos cargados.', interes: 'Se registra como gasto solo el interés de la cuota; el resto es devolución del préstamo.' },
  otorgado: { base: '#/finanzas/cobrar', lista: '#/finanzas/cobrar/prestamos', ficha: '#/finanzas/cobrar/prestamo/', quien: 'A quién se le prestó', contra: 'Se le prestó a',
    cuenta: 'Cuenta de donde salió la plata', falta: 'Falta cobrar', hecho: 'Cobrado', accion: 'Cobrar cuota', cuentaCuota: 'Entra a la cuenta', verbo: 'cobrar',
    titulo: 'Préstamos otorgados', sub: 'Plata que Golden le prestó a otras personas o negocios. Cada cuota que devuelven entra a una cuenta; solo el interés cuenta como ingreso.',
    vacio: 'No hay préstamos otorgados cargados.', interes: 'Se registra como ingreso solo el interés de la cuota; el resto es devolución del préstamo.' },
};

// ---------- cálculo para mostrar mientras se completa (el definitivo lo hace el backend) ----------
function calculo(monto, pct, n) {
  if (!(monto > 0) || !(pct >= 0) || !(Number.isInteger(n) && n >= 1)) return null;
  const M = Math.round(monto * 100), I = Math.round(M * pct / 100), Tt = M + I;
  const base = Math.floor(Tt / n / 100) * 100;
  return { interes: I / 100, total: Tt / 100, cuota: base / 100, ultima: (Tt - base * (n - 1)) / 100 };
}

// ======================= LISTA =======================
// otorgado: página propia (#/finanzas/cobrar/prestamos). tomado: pestaña de Cuentas por pagar (usa listaPrestamos + botón nuevoPrestamo).
export function vistaPrestamos(ctx, cont, tipo) {
  const t = T[tipo];
  const cuerpo = el('div', { class: 'stack', id: 'pm-lista', 'data-estado': 'cargando', 'data-tipo-prestamo': tipo });
  const head = cabecera(t.titulo, t.sub, el('button', { type: 'button', class: 'btn btn-gold', id: 'pm-btn-nuevo', onclick: () => nuevoPrestamo(ctx, tipo) }, 'Nuevo préstamo'));
  montar(cont, el('a', { class: 'btn btn-ghost btn-sm back-link', href: t.base, id: 'pm-volver-base' }, tipo === 'tomado' ? 'Volver a Cuentas por pagar' : 'Volver a Cuentas por cobrar'), head, cuerpo);
  listaPrestamos(ctx, cuerpo, tipo);
}

export function listaPrestamos(ctx, cuerpo, tipo) {
  const t = T[tipo];
  leer(ctx, cuerpo, 'prestamos', { tipo_prestamo: tipo }, (d) => {
    const l = d.prestamos || []; const tt = d.totales || {};
    montar(cuerpo,
      el('div', { class: 'prd-tiles', id: 'pm-totales' }, tile(t.falta, pesos(tt.falta), 'falta'), tile('Préstamos vigentes', String(tt.vigentes ?? 0), 'vigentes'),
        tile('Con cuotas vencidas', String(tt.con_cuotas_vencidas ?? 0), 'vencidas')),
      !l.length ? vacio(t.vacio) : el('div', { class: 'list', id: 'pm-items' }, l.map(p => el('a', { class: 'person-card cc-row', href: t.ficha + encodeURIComponent(p.prestamo_id), 'data-prestamo': p.prestamo_id },
        el('span', { class: 'pc-cell' }, el('span', { class: 'person-name', text: p.contraparte }),
          el('span', { class: 'person-also', text: 'Cuotas ' + p.cuotas_pagadas + ' de ' + p.cuotas + (p.proxima ? ' · próxima ' + pesos(p.proxima.importe) + ' vence ' + fmtFecha(p.proxima.vencimiento) : '') })),
        el('span', { class: 'pc-cell cc-saldo', text: pesos(p.falta) }),
        el('span', { class: 'pc-cell chips' }, chip(p.estado), p.cuotas_vencidas > 0 ? el('span', { class: 'chip off', text: p.cuotas_vencidas === 1 ? '1 cuota vencida' : p.cuotas_vencidas + ' cuotas vencidas' }) : null),
        el('span', { class: 'pc-cell pc-acciones' }, el('span', { class: 'pc-ver', 'aria-hidden': 'true', text: 'Ver' }))))),
      el('p', { class: 'muted small', text: 'El importe a la derecha es lo que ' + (tipo === 'tomado' ? 'falta pagar' : 'falta cobrar') + ', con interés incluido.' }));
  });
}

// ======================= NUEVO =======================
export async function nuevoPrestamo(ctx, tipo) {
  const t = T[tipo];
  const cuentas = await cuentasActivas(ctx); if (!cuentas) return;
  const sAnt = selector('pm-anterior', [['no', 'No, es nuevo (la plata ' + (tipo === 'tomado' ? 'entra' : 'sale') + ' hoy o hace poco)'], ['si', 'Sí, ya existía antes (no mueve plata)']], 'no');
  const iCon = entrada('pm-contraparte', { maxlength: '80' });
  const iMon = importeInput('pm-monto');
  const iPct = entrada('pm-interes', { type: 'text', inputmode: 'decimal', placeholder: 'Ej: 15' });
  const iCuo = entrada('pm-cuotas', { type: 'number', min: '1', max: '120', step: '1', placeholder: 'Ej: 12' });
  const iPri = entrada('pm-primera', { type: 'date' });
  const sCta = selector('pm-cuenta', opcionesCuentas(cuentas));
  const iFec = fechaInput('pm-fecha'); iFec.min = menos30();
  const iPag = entrada('pm-pagadas', { type: 'number', min: '0', max: '119', step: '1', value: '0' });
  const iFecAnt = entrada('pm-fecha-anterior', { type: 'date', max: hoyART() });
  const iObs = textoArea('pm-obs', 300);
  const zNuevo = el('div', { class: 'form-grid two', id: 'pm-zona-nuevo' }, campo('pm-cuenta', t.cuenta, sCta), campo('pm-fecha', 'Fecha', iFec, 'Hoy o hasta 30 días atrás.'));
  const zAnt = el('div', { class: 'form-grid two', id: 'pm-zona-anterior', hidden: true }, campo('pm-pagadas', 'Cuotas que ya se ' + (tipo === 'tomado' ? 'pagaron' : 'cobraron'), iPag),
    campo('pm-fecha-anterior', 'Fecha del préstamo (opcional)', iFecAnt));
  const zCalc = el('p', { class: 'muted small', id: 'pm-calculo', 'aria-live': 'polite' });
  const recalcular = () => {
    const k = calculo(numero(iMon.value), numero(iPct.value), Number(iCuo.value));
    zCalc.textContent = k ? 'Total a ' + (tipo === 'tomado' ? 'devolver' : 'cobrar') + ': ' + pesos(k.total) + ' (interés ' + pesos(k.interes) + ') · cuota de ' + pesos(k.cuota) + (k.ultima !== k.cuota ? ' (la última ' + pesos(k.ultima) + ')' : '') : '';
  };
  [iMon, iPct, iCuo].forEach(i => i.addEventListener('input', recalcular));
  sAnt.addEventListener('change', () => { const a = sAnt.value === 'si'; zNuevo.hidden = a; zAnt.hidden = !a; });
  operacion(ctx, {
    id: 'op-prestamo', titulo: 'Nuevo préstamo ' + (tipo === 'tomado' ? 'recibido' : 'otorgado'), prev: 'previsualizar_prestamo', reg: 'registrar_prestamo',
    form: el('div', { class: 'stack' }, campo('pm-anterior', '¿Es un préstamo que ya existía?', sAnt),
      el('div', { class: 'form-grid two' }, campo('pm-contraparte', t.quien, iCon), campo('pm-monto', 'Monto prestado', iMon), campo('pm-interes', 'Interés (%)', iPct, 'Sobre el monto. 0 si no tiene.'),
        campo('pm-cuotas', 'Cantidad de cuotas', iCuo), campo('pm-primera', 'Vence la primera cuota', iPri, 'Las demás, el mismo día de cada mes.')),
      zNuevo, zAnt, zCalc, campo('pm-obs', 'Observación (opcional)', iObs)),
    datos: () => {
      const ant = sAnt.value === 'si';
      const monto = numero(iMon.value); if (!(monto > 0)) return { __error: 'Ingresá el monto prestado.' };
      const pct = numero(iPct.value === '' ? '0' : iPct.value); if (pct === null || Number.isNaN(pct) || pct < 0) return { __error: 'El interés tiene que ser un número (0 si no tiene).' };
      const n = Number(iCuo.value); if (!Number.isInteger(n) || n < 1 || n > 120) return { __error: 'La cantidad de cuotas tiene que ser entre 1 y 120.' };
      if (!iPri.value) return { __error: 'Indicá cuándo vence la primera cuota.' };
      if (!texto(iCon.value)) return { __error: tipo === 'tomado' ? 'Escribí quién prestó la plata.' : 'Escribí a quién se le prestó.' };
      const c = { tipo_prestamo: tipo, contraparte: iCon.value.trim(), monto, interes_pct: pct, cuotas: n, fecha_primera_cuota: iPri.value, anterior: ant };
      if (ant) {
        const p = Number(iPag.value || 0); if (!Number.isInteger(p) || p < 0 || p >= n) return { __error: 'Las cuotas ya pagadas tienen que ser menos que el total de cuotas.' };
        c.cuotas_pagadas = p; if (iFecAnt.value) c.fecha = iFecAnt.value;
      } else {
        if (!iFec.value || iFec.value > hoyART() || iFec.value < iFec.min) return { __error: 'La fecha puede ser de hoy o de hasta 30 días atrás. Si es más vieja, cargalo como préstamo que ya existía.' };
        c.cuenta_financiera_id = sCta.value; c.fecha = iFec.value;
      }
      return conOpcionales(c, { observacion: texto(iObs.value) });
    },
    resumen: (d) => {
      const p = d.prestamo || {}; const q = p.detalle_cuotas || []; const ult = q[q.length - 1];
      return resumenOp([filaDato(t.contra, p.contraparte), filaDato('Monto', pesos(p.monto), 'monto'), filaDato('Interés', p.interes_pct + '% = ' + pesos(p.interes_total), 'interes'),
        filaDato('Total a ' + (tipo === 'tomado' ? 'devolver' : 'cobrar'), pesos(p.total), 'total'),
        filaDato('Cuotas', p.cuotas + ' de ' + pesos((q[0] || {}).importe) + (ult && q.length > 1 && ult.importe !== q[0].importe ? ' (la última ' + pesos(ult.importe) + ')' : ''), 'cuotas'),
        filaDato('Primera cuota', fmtFecha(p.fecha_primera_cuota)), ult ? filaDato('Última cuota', fmtFecha(ult.vencimiento)) : null,
        p.anterior ? filaDato('Ya ' + (tipo === 'tomado' ? 'pagadas' : 'cobradas'), String(p.cuotas_pagadas_previas), 'previas') : filaDato(t.cuenta, (d.cuenta || {}).nombre),
        !p.anterior ? filaDato('Saldo de la cuenta después', pesos(d.saldo_cuenta_proyectado), 'saldo_cuenta') : null],
        [d.advertencia, p.anterior ? 'Es un préstamo que ya existía: no mueve plata de ninguna cuenta.' : 'La plata ' + (tipo === 'tomado' ? 'entra a' : 'sale de') + ' la cuenta, pero no cuenta como ' + (tipo === 'tomado' ? 'ingreso' : 'gasto') + '.'].filter(Boolean).join(' '));
    },
    ok: (r) => ctx.ir(r.datos && PRE.test(r.datos.prestamo_id || '') ? t.ficha + r.datos.prestamo_id : t.lista),
  });
}

// ======================= FICHA =======================
export function fichaPrestamo(ctx, cont, tipo, pid) {
  const t = T[tipo];
  const cuerpo = el('div', { class: 'stack', id: 'pm-ficha', 'data-estado': 'cargando', 'data-prestamo': pid });
  montar(cont, el('a', { class: 'btn btn-ghost btn-sm back-link', href: t.lista, id: 'pm-volver' }, 'Volver a ' + t.titulo.toLowerCase()), cuerpo);
  if (!PRE.test(pid)) return montar(cuerpo, aviso('error', 'El préstamo indicado no es válido.', 'PRESTAMO_INEXISTENTE'));
  leer(ctx, cuerpo, 'prestamo', { prestamo_id: pid }, (d) => {
    const p = d.prestamo || {};
    if (p.tipo && p.tipo !== tipo) return ctx.ir(T[p.tipo].ficha + encodeURIComponent(pid));
    const q = p.detalle_cuotas || [];
    const recargar = () => ctx.ir(t.ficha + encodeURIComponent(pid));
    const acciones = [];
    if (p.estado === 'vigente' && p.proxima) {
      const b = el('button', { type: 'button', class: 'btn btn-gold btn-sm', id: 'pm-btn-cuota' }, t.accion + ' ' + p.proxima.nro);
      b.addEventListener('click', conBloqueo(b, () => cuota(ctx, tipo, p, recargar), 'Abriendo…'));
      acciones.push(b);
    }
    if (p.estado === 'vigente' && !p.tiene_pagos_sistema) acciones.push(el('button', { type: 'button', class: 'btn btn-ghost btn-sm', id: 'pm-btn-anular', onclick: () => anular(ctx, tipo, p) }, 'Anular'));
    montar(cuerpo,
      el('div', { class: 'card stack section-card' },
        el('div', { class: 'card-head' }, el('div', null, el('h2', { class: 'section-title', id: 'pm-contraparte', text: p.contraparte }),
          el('p', { class: 'card-sub', text: p.tipo_txt + (p.anterior ? ' · cargado como préstamo que ya existía' : '') })),
          el('span', { class: 'spacer' }), el('span', { class: 'chips' }, chip(p.estado), p.cuotas_vencidas > 0 ? el('span', { class: 'chip off', text: p.cuotas_vencidas === 1 ? '1 cuota vencida' : p.cuotas_vencidas + ' cuotas vencidas' }) : null)),
        el('div', { class: 'prd-tiles', id: 'pm-tiles' }, tile('Monto prestado', pesos(p.monto), 'monto'), tile('Total con interés', pesos(p.total), 'total'),
          tile(t.hecho, pesos(p.pagado), 'pagado'), tile(t.falta, pesos(p.falta), 'falta')),
        resumenOp([filaDato('Interés', p.interes_pct + '% = ' + pesos(p.interes_total)), filaDato('Interés ya ' + (tipo === 'tomado' ? 'pagado' : 'cobrado'), pesos(p.interes_pagado)),
          filaDato('Cuotas', p.cuotas_pagadas + ' de ' + p.cuotas), p.proxima ? filaDato('Próxima cuota', 'N° ' + p.proxima.nro + ' · ' + pesos(p.proxima.importe) + ' · vence ' + fmtFecha(p.proxima.vencimiento), 'proxima') : null,
          p.cuenta ? filaDato(t.cuenta, p.cuenta) : null, filaDato('Fecha del préstamo', fmtFecha(p.fecha)), p.observacion ? filaDato('Observación', p.observacion) : null,
          p.estado === 'anulado' ? filaDato('Motivo de anulación', p.motivo_anulacion) : null]),
        acciones.length ? el('div', { class: 'row', id: 'pm-acciones' }, acciones) : null),
      el('h3', { text: 'Cuotas' }),
      !q.length ? vacio('Sin cuotas.') : tabla(['N°', 'Vence', 'Importe', 'Estado'], q.map(c => ({ dataset: { cuota: String(c.nro), estadoCuota: c.estado },
        celdas: [String(c.nro), fmtFecha(c.vencimiento), pesos(c.importe),
          c.estado === 'pagada' ? (tipo === 'tomado' ? 'Pagada' : 'Cobrada') + ' el ' + fmtFecha(c.fecha_pago) + (c.cuenta ? ' · ' + c.cuenta : '')
            : c.estado === 'pagada_antes' ? (tipo === 'tomado' ? 'Pagada' : 'Cobrada') + ' antes del sistema' : CUOTA_TXT[c.estado] || c.estado] })), 'pm-cuotas'),
      el('p', { class: 'muted small', text: t.interes + ' Las cuotas registradas no se editan ni se borran.' }));
  });
}

async function cuota(ctx, tipo, p, alTerminar) {
  const t = T[tipo];
  const cuentas = await cuentasActivas(ctx); if (!cuentas) return;
  const q = p.proxima;
  const sCta = selector('pc-cuenta', opcionesCuentas(cuentas));
  const iFec = fechaInput('pc-fecha'); iFec.min = menos30();
  const iObs = textoArea('pc-obs', 300);
  operacion(ctx, {
    id: 'op-cuota-prestamo', titulo: t.accion + ' ' + q.nro + ' de ' + p.cuotas, prev: 'previsualizar_cuota_prestamo', reg: 'registrar_cuota_prestamo',
    form: el('div', { class: 'stack' }, el('p', { text: p.contraparte + ' · cuota ' + q.nro + ' de ' + p.cuotas + ' · ' + pesos(q.importe) + ' · vence ' + fmtFecha(q.vencimiento) }),
      el('div', { class: 'form-grid two' }, campo('pc-cuenta', t.cuentaCuota, sCta), campo('pc-fecha', 'Fecha', iFec, 'Hoy o hasta 30 días atrás.')), campo('pc-obs', 'Observación (opcional)', iObs)),
    datos: () => {
      if (!iFec.value || iFec.value > hoyART() || iFec.value < iFec.min) return { __error: 'La fecha puede ser de hoy o de hasta 30 días atrás.' };
      return conOpcionales({ prestamo_id: p.prestamo_id, cuenta_financiera_id: sCta.value, fecha: iFec.value }, { observacion: texto(iObs.value) });
    },
    resumen: (d) => { const c = d.cuota || {}; return resumenOp([filaDato('Cuota', c.nro + ' de ' + ((d.prestamo || {}).cuotas || p.cuotas)), filaDato('Importe', pesos(c.importe), 'importe'),
      filaDato('Devolución del préstamo', pesos(c.capital), 'capital'), filaDato('Interés', pesos(c.interes), 'interes'), filaDato(t.cuentaCuota, (d.cuenta || {}).nombre),
      filaDato('Fecha', fmtFecha(d.fecha)), filaDato('Saldo de la cuenta después', pesos(d.saldo_cuenta_proyectado), 'saldo_cuenta'), filaDato(t.falta + ' después', pesos(d.falta_despues), 'falta_despues')],
      [d.advertencia, t.interes].filter(Boolean).join(' ')); },
    ok: alTerminar,
  });
}

function anular(ctx, tipo, p) {
  const t = T[tipo];
  const iMot = entrada('pa-motivo', { maxlength: '300', placeholder: 'Por ejemplo: cargado por error' });
  operacion(ctx, {
    id: 'op-anular-prestamo', titulo: 'Anular préstamo', prev: 'previsualizar_anular_prestamo', reg: 'registrar_anular_prestamo', textoConfirmar: 'Anular préstamo',
    form: el('div', { class: 'stack' }, el('p', { text: p.contraparte + ' · ' + pesos(p.monto) }), campo('pa-motivo', 'Motivo', iMot)),
    datos: () => { const m = texto(iMot.value); return m && m.length >= 3 ? { prestamo_id: p.prestamo_id, motivo: m } : { __error: 'Escribí el motivo.' }; },
    resumen: (d) => resumenOp([filaDato('Préstamo', p.contraparte), filaDato('Monto', pesos(p.monto))], d.nota),
    ok: () => ctx.ir(t.lista),
  });
}
