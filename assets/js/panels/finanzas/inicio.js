// Admin Finanzas → Inicio. Todo lo que se muestra lo calcula el backend (Consultas PROD): saldos por cuenta desde movimientos,
// ingresos / gastos / resultado neto del mes (las transferencias no cuentan), cuentas por cobrar y por pagar, revisiones y extras pendientes.
import { el, montar } from '../../ui.js';
import { pesos as pesosReal, fmtFecha, tile, tabla, vacio, leer, hoyART, conceptoMov } from './comun.js';

// 27/10 (pedido del usuario): por seguridad los montos de Inicio arrancan ocultos; el botón del ojo los muestra/oculta (no se guarda).
export function vistaInicio(ctx, cont, mostrar = false) {
  const pesos = (v) => (mostrar ? pesosReal(v) : '$ ••••••');
  const bOjo = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', id: 'fin-ojo', 'aria-pressed': String(mostrar), title: mostrar ? 'Ocultar montos' : 'Mostrar montos',
    onclick: () => vistaInicio(ctx, cont, !mostrar) }, (mostrar ? '🙈 Ocultar montos' : '👁 Mostrar montos'));
  const hoy = hoyART();
  const desde = hoy.slice(0, 8) + '01';
  const periodo = el('div', { class: 'stack', id: 'fin-periodo', 'data-estado': 'cargando' });
  const cuerpo = el('div', { class: 'stack', id: 'fin-resumen', 'data-estado': 'cargando' });
  const zonaExtras = el('div', { class: 'stack', id: 'fin-aviso-extras-zona' });
  const zonaAtrasados = el('div', { class: 'stack', id: 'fin-atrasados', 'data-estado': 'cargando' }); // 07/12: deben hace más de 10 días // 10/11: aviso arriba si algún extra no se cobró solo
  const atajo = (id, titulo, texto, boton, clase) => el('div', { class: 'shortcut', 'data-atajo': 'fin-' + id },
    el('span', { class: 'shortcut-ico', 'aria-hidden': 'true' }), el('h3', { text: titulo }), el('p', { class: 'muted small', text: texto }),
    el('a', { class: 'btn ' + clase, href: '#/finanzas/' + id }, boton));
  montar(cont, el('div', { class: 'card stack card-welcome' },
    el('div', null, el('div', { class: 'row' }, el('span', { class: 'eyebrow', text: 'Resumen' }), el('span', { class: 'spacer' }), bOjo), el('h2', { text: 'Inicio' }),
      el('p', { class: 'muted', text: 'Mes en curso (' + fmtFecha(desde) + ' al ' + fmtFecha(hoy) + '). Todo se calcula desde los movimientos registrados.' })),
    zonaExtras, periodo, cuerpo, zonaAtrasados,
    el('div', { class: 'shortcut-grid' },
      atajo('cobros', 'Cobros del día', 'Revisá las boletas y tildá quién pagó.', 'Ir a Cobros', 'btn-primary'),
      atajo('gastos', 'Registrar gasto', 'Dinero que sale por un gasto.', 'Nuevo gasto', 'btn-ghost'),
      atajo('pendientes', 'Pendientes', 'Lo que necesita revisión.', 'Ir a Pendientes', 'btn-ghost'))));
  // 05/12 (pedido del usuario): "Cuentas por cobrar" va arriba, al lado de Ingresos. Llega de otra lectura (resumen_finanzas): se completa cuando estén las dos.
  let porCobrar;
  const tCobrar = () => tile('Cuentas por cobrar', porCobrar === undefined ? '…' : pesos(porCobrar), 'por_cobrar');
  leer(ctx, periodo, 'resumen_periodo', { fecha_desde: desde, fecha_hasta: hoy }, (d) => {
    const cuentas = d.cuentas || [];
    const recientes = d.movimientos_recientes || [];
    montar(periodo,
      el('div', { class: 'prd-tiles', id: 'fin-tiles' },
        tile('Saldo disponible', pesos(d.saldo_total_disponible), 'disponible'), tile('Ingresos del mes', pesos(d.ingresos), 'ingresos'), tCobrar(),
        tile('Gastos del mes', pesos(d.gastos), 'gastos'), tile('Resultado del mes', pesos(d.resultado_neto), 'resultado_mes'),
        // 26/10 (pedido del usuario): Neto = toda la plata de las cuentas menos lo que se debe (deudas y sueldos liquidados sin pagar).
        tile('Neto (plata − deudas)', typeof d.saldo_total_disponible === 'number' && typeof d.cuentas_por_pagar === 'number' ? pesos(Math.round((d.saldo_total_disponible - d.cuentas_por_pagar) * 100) / 100) : '—', 'neto'),
        tile('Cuentas por pagar', pesos(d.cuentas_por_pagar), 'por_pagar'), tile('Revisiones pendientes', String(d.revisiones_pendientes ?? 0), 'revisiones')),
      el('p', { class: 'muted small', text: 'Ingresos y gastos cuentan lo cargado desde el corte del 05/12 (19:35), cuando las cuentas se igualaron a la plata real. Cuentas por cobrar = lo que deben los clientes. Neto = saldo disponible − cuentas por pagar. Resultado del mes = ingresos − gastos del mes. Las transferencias entre cuentas no son ingreso ni gasto; los sueldos cuentan como gasto cuando se pagan.' }),
      // 07/12: con una sola cuenta (Caja Golden) no hace falta la tabla por cuenta.
      cuentas.filter(c => c.activa).length > 1 ? el('h3', { text: 'Saldo por cuenta' }) : null,
      cuentas.filter(c => c.activa).length <= 1 ? null : tabla(['Cuenta', 'Estado', 'Saldo'], cuentas.map(c => ({ dataset: { cuenta: c.cuenta_id },
        celdas: [c.nombre, c.activa ? 'Activa' : 'Inactiva', pesos(c.saldo)] })), 'fin-cuentas'),
      el('h3', { text: 'Movimientos recientes' }),
      !recientes.length ? vacio('Todavía no hay movimientos de dinero.') : tabla(['Concepto', 'Fecha', 'Tipo', 'Cuenta', 'Importe'], recientes.map(m => ({ dataset: { mov: m.movimiento_id },
        celdas: [conceptoMov(m), fmtFecha(m.fecha), m.tipo_label || m.tipo, [m.cuenta_origen, m.cuenta_destino].filter(Boolean).join(' → ') || '—', pesos(m.monto)] })), 'fin-recientes'));
  });
  leer(ctx, cuerpo, 'resumen_finanzas', {}, (d) => {
    porCobrar = d.total_falta_pagar;
    const viejo = periodo.querySelector('[data-tile="por_cobrar"]');
    if (viejo) viejo.replaceWith(tCobrar());
    montar(cuerpo,
      el('div', { class: 'prd-tiles', id: 'fin-tiles-cc' },
        tile('Saldo a favor de clientes', pesos(d.total_saldo_a_favor), 'a_favor'),
        tile('Alertas de conciliación', String((d.inconsistencias || 0) + (d.pagos_no_conciliados || 0) + (d.extras_en_error || 0)), 'alertas')),
      // 10/11 (pedido del usuario): los extras se cobran solos; solo se avisa si alguno no se pudo cobrar (con botón para revisarlo).

      el('p', { class: 'muted small', text: 'Cuenta corriente calculada: ' + fmtFecha(d.generado_al) }));
    const nEx = (d.extras_pendientes || 0) + (d.extras_en_error || 0);
    montar(zonaExtras, nEx > 0 ? el('div', { class: 'notice pending', id: 'fin-aviso-extras', role: 'alert' },
      el('div', { class: 'row' }, el('span', { text: nEx === 1 ? 'Hay 1 extra que no se pudo cobrar solo.' : 'Hay ' + nEx + ' extras que no se pudieron cobrar solos.' }), el('span', { class: 'spacer' }),
        el('a', { class: 'btn btn-primary btn-sm', href: '#/finanzas/extras' }, 'Revisar extras'))) : null);
  });
  // 07/12 (pedido del usuario): clientes que deben desde hace más de 10 días (los pagos se aplican a lo más viejo).
  leer(ctx, zonaAtrasados, 'cobros_atrasados', {}, (d) => {
    const l = d.clientes || [];
    montar(zonaAtrasados, el('h3', { text: 'Deben hace más de ' + (d.dias_limite || 10) + ' días' }),
      !l.length ? el('p', { class: 'muted small', text: 'Nadie debe hace más de ' + (d.dias_limite || 10) + ' días.' })
        : tabla(['Cliente', 'Debe desde', 'Días', 'Debe hoy'], l.map(c => ({ dataset: { persona: c.persona_id },
          celdas: [el('a', { href: '#/finanzas/cobrar/' + encodeURIComponent(c.persona_id), text: c.nombre || 'Cliente' }), fmtFecha(c.desde), String(c.dias), pesos(c.deuda)] })), 'fin-atrasados-tabla'));
  });
}
