// Admin Finanzas → Cobros, Gastos y Transferencias. Cada escritura: previsualizar → confirmar → registrar (mismo operacion_id).
// Cobro: entra dinero a una cuenta y baja la cuenta corriente de la persona (Cuenta Corriente Escrituras PROD).
// Gasto: sale dinero de una cuenta; impacta el resultado. La categoría 'empleado' no existe acá: los sueldos van por Cuentas por pagar.
// Transferencia: mismo importe sale de origen y entra en destino; no es ingreso ni gasto (no cambia el resultado neto).
import { el, montar, conBloqueo } from '../../ui.js';
import { pesos, fmtFecha, cabecera, tabla, vacio, leer, operacion, campo, entrada, importeInput, fechaInput, textoArea, selector, numero, texto, conOpcionales,
  resumenOp, filaDato, cuentasActivas, opcionesCuentas, CATEGORIA_TXT, TIPO, conceptoMov, hoyART } from './comun.js';

const CATEGORIAS_GASTO = ['proveedor', 'servicio', 'alquiler', 'impuesto', 'otro'];
const d0nota = (ds) => ds.map(d => d.advertencia).filter(Boolean).join(' ') || 'Se registra un gasto por cada cuenta, con el mismo concepto.';

function recientes(ctx, zona, tipo, vacioTxt) {
  leer(ctx, zona, 'movimientos', { tipo_movimiento: tipo }, (d) => {
    const l = d.items || [];
    montar(zona, el('h3', { text: 'Del mes en curso' }),
      !l.length ? vacio(vacioTxt) : tabla(['Concepto', 'Fecha', 'Cuenta', 'Persona', 'Importe'], l.map(m => ({ dataset: { mov: m.id },
        celdas: [conceptoMov(m, false), fmtFecha(m.fecha), [m.cuenta_origen, m.cuenta_destino].filter(Boolean).join(' → ') || '—', m.persona || '—', pesos(m.importe)] })), 'mov-' + tipo),
      d.total > l.length ? el('a', { class: 'btn btn-ghost btn-sm', href: '#/finanzas/movimientos' }, 'Ver todos en Movimientos') : null);
  });
}
const lanzar = (id, txt, fn) => { const b = el('button', { type: 'button', class: 'btn btn-gold', id }, txt); b.addEventListener('click', conBloqueo(b, fn, 'Abriendo…')); return b; };

// ======================= COBROS =======================
export function vistaCobros(ctx, cont) {
  const zona = el('div', { class: 'stack', id: 'cobros-lista', 'data-estado': 'cargando' });
  montar(cont, cabecera('Cobros', 'Dinero que entra de clientes y repartidores. Baja la deuda de su cuenta corriente.', lanzar('btn-nuevo-cobro', 'Nuevo cobro', () => nuevoCobro(ctx))), zona);
  recientes(ctx, zona, 'cobro', 'Todavía no hay cobros este mes.');
}
// persona = { persona_id, nombre } opcional (desde la ficha de Cuentas por cobrar).
export async function nuevoCobro(ctx, persona, alTerminar, importeInicial) {
  const cuentas = await cuentasActivas(ctx); if (!cuentas) return;
  let elegida = persona || null;
  const zPersona = el('div', { class: 'stack', id: 'cb-persona' });
  const iBus = entrada('cb-buscar', { type: 'search', maxlength: '60', placeholder: 'Nombre…' });
  const zRes = el('div', { class: 'stack', id: 'cb-resultados' });
  const pintarPersona = () => montar(zPersona, elegida
    ? el('div', { class: 'row', 'data-persona-elegida': elegida.persona_id }, el('strong', { text: elegida.nombre }), el('span', { class: 'spacer' }),
      persona ? null : el('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'data-accion': 'cambiar-persona', onclick: () => { elegida = null; pintarPersona(); } }, 'Cambiar'))
    : el('div', { class: 'stack' }, campo('cb-buscar', 'Persona', el('div', { class: 'row' }, iBus, bBus)), zRes));
  const bBus = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', id: 'cb-btn-buscar' }, 'Buscar');
  bBus.addEventListener('click', conBloqueo(bBus, async () => {
    const res = await ctx.pedir(TIPO, 'buscar_personas', { texto: iBus.value });
    if (res.falla) return montar(zRes, el('p', { class: 'notice error', text: 'No pudimos buscar. Reintentá.' }));
    if (ctx.revisarFinSesion(res.r)) return;
    if (!res.r.success) return montar(zRes, el('p', { class: 'notice error', 'data-codigo': res.r.codigo, text: res.r.codigo === 'FILTRO_INVALIDO' ? 'Escribí al menos 2 letras.' : (res.r.mensaje || 'No se pudo buscar.') }));
    const l = (res.r.datos || {}).personas || [];
    montar(zRes, !l.length ? el('p', { class: 'muted small', text: 'Sin resultados con cuenta de cliente o repartidor.' })
      : el('div', { class: 'list' }, l.map(p => el('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'data-elegir-persona': p.persona_id,
        onclick: () => { elegida = { persona_id: p.persona_id, nombre: p.nombre }; pintarPersona(); } }, p.nombre + ' · ' + (p.roles || []).join(', ')))));
  }, 'Buscando…'));
  iBus.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); bBus.click(); } });
  pintarPersona();
  const iImp = importeInput('cb-importe', importeInicial); // 07/12: desde la boleta viene el total ya puesto
  const sCta = selector('cb-cuenta', opcionesCuentas(cuentas));
  const iObs = textoArea('cb-obs', 500);
  // 29/11: fecha del cobro (por si se olvidaron de cargarlo): hoy o hasta 30 días atrás.
  const iFec = fechaInput('cb-fecha');
  iFec.min = new Date(Date.parse(hoyART() + 'T00:00:00Z') - 30 * 86400e3).toISOString().slice(0, 10);
  operacion(ctx, {
    id: 'op-cobro', titulo: 'Nuevo cobro', prev: 'previsualizar_cobro', reg: 'registrar_cobro',
    form: el('div', { class: 'stack' }, zPersona, el('div', { class: 'form-grid two' }, campo('cb-importe', 'Importe', iImp), campo('cb-cuenta', 'Entra en la cuenta', sCta), campo('cb-fecha', 'Fecha del cobro', iFec)),
      campo('cb-obs', 'Observación (opcional)', iObs)),
    datos: () => {
      if (!elegida) return { __error: 'Elegí la persona que paga.' };
      const imp = numero(iImp.value); if (!(imp > 0)) return { __error: 'Ingresá un importe mayor a 0.' };
      if (!iFec.value || iFec.value > hoyART() || iFec.value < iFec.min) return { __error: 'La fecha del cobro puede ser de hoy o de hasta 30 días atrás.' };
      return conOpcionales({ persona_id: elegida.persona_id, importe: imp, cuenta_financiera_id: sCta.value, fecha_cobro: iFec.value }, { observacion: texto(iObs.value) });
    },
    resumen: (d) => resumenOp([filaDato('Persona', elegida && elegida.nombre), filaDato('Importe', pesos(d.importe_pago), 'importe'), filaDato('Entra en', (d.cuenta_financiera || {}).nombre), filaDato('Fecha del cobro', fmtFecha(d.fecha_cobro || iFec.value), 'fecha_cobro'),
      filaDato('Debe hoy', pesos(d.falta_pagar_actual), 'falta_actual'), filaDato('Debe después', pesos(d.falta_pagar_proyectado), 'falta_despues'),
      d.saldo_a_favor_proyectado > 0 ? filaDato('Saldo a favor después', pesos(d.saldo_a_favor_proyectado), 'a_favor_despues') : null], d.advertencia),
    ok: () => alTerminar ? alTerminar() : ctx.ir('#/finanzas/cobros'),
  });
}

// ======================= GASTOS =======================
export function vistaGastos(ctx, cont) {
  const zona = el('div', { class: 'stack', id: 'gastos-lista', 'data-estado': 'cargando' });
  montar(cont, cabecera('Gastos', 'Dinero que sale por un gasto. Impacta el resultado. Los sueldos se cargan y pagan desde Cuentas por pagar.', lanzar('btn-nuevo-gasto', 'Nuevo gasto', () => nuevoGasto(ctx))), zona);
  recientes(ctx, zona, 'gasto', 'Todavía no hay gastos este mes.');
}
async function nuevoGasto(ctx) {
  const cuentas = await cuentasActivas(ctx); if (!cuentas) return;
  const sCat = selector('gs-categoria', CATEGORIAS_GASTO.map(k => [k, CATEGORIA_TXT[k]]));
  const iCon = entrada('gs-concepto', { maxlength: '120' });
  const iBen = entrada('gs-beneficiario', { maxlength: '80' });
  const iFec = fechaInput('gs-fecha');
  const iObs = textoArea('gs-obs', 500);
  // 07/12: la plata puede salir de varias cuentas. Cada cuenta con su importe; con más de una se registra un gasto por cuenta (mismo concepto).
  const filas = [];
  const zCtas = el('div', { class: 'stack', id: 'gs-cuentas' });
  const totalTxt = el('p', { class: 'small', id: 'gs-total', 'aria-live': 'polite' });
  const pintarTotal = () => {
    const vals = filas.map(f => numero(f.imp.value));
    totalTxt.textContent = filas.length > 1 ? 'Total del gasto: ' + (vals.every(v => v > 0) ? pesos(Math.round(vals.reduce((a, b) => a + b, 0) * 100) / 100) : '—') : '';
  };
  const agregarCuenta = () => {
    const k = filas.length ? Math.max(...filas.map(f => f.k)) + 1 : 0;
    const usadas = filas.map(f => f.cta.value);
    const libre = cuentas.find(c => !usadas.includes(c.cuenta_id));
    const f = { k, imp: importeInput('gs-importe-' + k), cta: selector('gs-cuenta-' + k, opcionesCuentas(cuentas), libre ? libre.cuenta_id : undefined) };
    f.imp.addEventListener('input', pintarTotal);
    f.quitar = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'data-accion': 'quitar-cuenta', onclick: () => { filas.splice(filas.indexOf(f), 1); pintar(); } }, 'Quitar');
    filas.push(f); pintar();
  };
  const bOtra = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', id: 'gs-otra-cuenta', onclick: agregarCuenta }, '+ Otra cuenta');
  const pintar = () => {
    bOtra.hidden = filas.length >= cuentas.length;
    montar(zCtas, filas.map((f, i) => el('div', { class: 'form-grid two', 'data-fila-cuenta': String(f.k) },
      campo(f.cta.id, i ? 'Y también de' : 'Sale de la cuenta', f.cta), campo(f.imp.id, filas.length > 1 ? 'Importe de esta cuenta' : 'Importe', filas.length > 1 ? el('div', { class: 'row' }, f.imp, f.quitar) : f.imp))),
      el('div', { class: 'row' }, bOtra), totalTxt);
    pintarTotal();
  };
  agregarCuenta();
  operacion(ctx, {
    id: 'op-gasto', titulo: 'Nuevo gasto', prev: 'previsualizar_gasto', reg: 'registrar_gasto',
    form: el('div', { class: 'stack' }, el('div', { class: 'form-grid two' }, campo('gs-categoria', 'Categoría', sCat), campo('gs-concepto', 'Concepto', iCon),
      campo('gs-beneficiario', 'A quién se pagó (opcional)', iBen), campo('gs-fecha', 'Fecha', iFec)), zCtas,
      campo('gs-obs', 'Observación (opcional)', iObs)),
    datos: () => {
      const partes = [];
      for (const f of filas) {
        const imp = numero(f.imp.value); if (!(imp > 0)) return { __error: filas.length > 1 ? 'Ingresá un importe mayor a 0 en cada cuenta.' : 'Ingresá un importe mayor a 0.' };
        partes.push({ cuenta: f.cta.value, imp });
      }
      if (new Set(partes.map(x => x.cuenta)).size !== partes.length) return { __error: 'Hay una cuenta repetida: juntá el importe en una sola fila.' };
      const base = { categoria: sCat.value, concepto: iCon.value, fecha: iFec.value };
      const extra = { beneficiario: texto(iBen.value), observacion: texto(iObs.value) };
      if (partes.length === 1) return conOpcionales(Object.assign({}, base, { importe: partes[0].imp, cuenta_financiera_id: partes[0].cuenta }), extra);
      const total = Math.round(partes.reduce((a, x) => a + x.imp, 0) * 100) / 100;
      const nota = 'Pagado desde ' + partes.length + ' cuentas (total ' + pesos(total) + ')';
      return { __partes: partes.map(x => conOpcionales(Object.assign({}, base, { importe: x.imp, cuenta_financiera_id: x.cuenta }),
        Object.assign({}, extra, { observacion: (extra.observacion ? extra.observacion + ' · ' : '') + nota }))) };
    },
    resumenPartes: (ds, ps) => resumenOp([filaDato('Concepto', ds[0].concepto), filaDato('Categoría', CATEGORIA_TXT[ds[0].categoria] || ds[0].categoria),
      filaDato('Total', pesos(Math.round(ps.reduce((a, x) => a + x.importe, 0) * 100) / 100), 'importe'),
      ...ds.map((d, i) => filaDato('Sale de ' + ((d.cuenta || {}).nombre || ''), pesos(d.importe) + ' · queda ' + pesos(d.saldo_cuenta_proyectado), 'parte-' + i)),
      filaDato('Fecha', fmtFecha(ds[0].fecha))], d0nota(ds)),
    resumen: (d) => resumenOp([filaDato('Concepto', d.concepto), filaDato('Categoría', CATEGORIA_TXT[d.categoria] || d.categoria), filaDato('Importe', pesos(d.importe), 'importe'),
      filaDato('Sale de', (d.cuenta || {}).nombre), filaDato('Saldo de la cuenta después', pesos(d.saldo_cuenta_proyectado), 'saldo_despues'), filaDato('Fecha', fmtFecha(d.fecha))], d.advertencia),
    ok: () => ctx.ir('#/finanzas/gastos'),
  });
}

// ======================= TRANSFERENCIAS =======================
export function vistaTransferencias(ctx, cont) {
  const zona = el('div', { class: 'stack', id: 'transf-lista', 'data-estado': 'cargando' });
  montar(cont, cabecera('Transferencias', 'Mover dinero entre cuentas propias. No es ingreso ni gasto: el resultado neto no cambia.', lanzar('btn-nueva-transferencia', 'Nueva transferencia', () => nuevaTransferencia(ctx))), zona);
  recientes(ctx, zona, 'transferencia', 'Todavía no hay transferencias este mes.');
}
async function nuevaTransferencia(ctx) {
  const cuentas = await cuentasActivas(ctx); if (!cuentas) return;
  const sOri = selector('tr-origen', opcionesCuentas(cuentas));
  const sDes = selector('tr-destino', opcionesCuentas(cuentas), cuentas.length > 1 ? cuentas[1].cuenta_id : undefined);
  const iImp = importeInput('tr-importe');
  const iFec = fechaInput('tr-fecha');
  const iObs = textoArea('tr-obs', 500);
  operacion(ctx, {
    id: 'op-transferencia', titulo: 'Nueva transferencia', prev: 'previsualizar_transferencia', reg: 'registrar_transferencia',
    form: el('div', { class: 'stack' }, el('div', { class: 'form-grid two' }, campo('tr-origen', 'Sale de', sOri), campo('tr-destino', 'Entra en', sDes),
      campo('tr-importe', 'Importe', iImp), campo('tr-fecha', 'Fecha', iFec)), campo('tr-obs', 'Observación (opcional)', iObs)),
    datos: () => {
      if (sOri.value === sDes.value) return { __error: 'La cuenta de origen y la de destino tienen que ser distintas.' };
      const imp = numero(iImp.value); if (!(imp > 0)) return { __error: 'Ingresá un importe mayor a 0.' };
      return conOpcionales({ cuenta_origen_id: sOri.value, cuenta_destino_id: sDes.value, importe: imp, fecha: iFec.value }, { observacion: texto(iObs.value) });
    },
    resumen: (d) => resumenOp([filaDato('Importe', pesos(d.importe), 'importe'),
      filaDato('Sale de', (d.cuenta_origen || {}).nombre + ' · queda ' + pesos(d.saldo_origen_proyectado), 'origen'),
      filaDato('Entra en', (d.cuenta_destino || {}).nombre + ' · queda ' + pesos(d.saldo_destino_proyectado), 'destino'), filaDato('Fecha', fmtFecha(d.fecha))],
      'No es ingreso ni gasto: el resultado neto no cambia.'),
    ok: () => ctx.ir('#/finanzas/transferencias'),
  });
}
