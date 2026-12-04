// Admin General → Stock (04/12, etapa 1). Backend: GOLDEN - Stock PROD (acciones stock_*).
// - Solo los productos marcados "controla stock" (pizza lista, bizcochos, bandejitas...). Pan y facturas no.
// - Stock = último conteo + lo que entró − pedidos de planillas cerradas (incluye habituales) − extras entregados.
// - "Entró stock" suma; "Contar" fija lo que hay de verdad y, si no coincide, deja un pendiente para resolver.
// - Etapa 1: todavía no bloquea pedidos ni extras.
import * as ops from '../../ops.js';
import { el, montar, aviso, avisoBackend, modal, conBloqueo, toast } from '../../ui.js';
import { llamar, TEXTO_FALLA } from '../../api.js';

const TIPO = 'admin_general';
const fnum = (v) => (typeof v === 'number' && Number.isFinite(v) ? String(Math.round(v * 1000) / 1000).replace('.', ',') : '—');
const uTxt = (u) => (/^x\d+u$/i.test(u || '') ? 'paquetes' : (u || ''));
const leerCant = (v) => { const t = String(v == null ? '' : v).trim(); if (t === '') return NaN; const n = Number(t.replace(',', '.')); return Number.isFinite(n) ? n : NaN; };
const fechaHora = (iso) => { const d = new Date(iso); return isNaN(d) ? '—' : d.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' }); };

async function leer(ctx, cont, accion, campos, pintar) {
  const res = await llamar(Object.assign({}, ctx.base(TIPO), { accion }, campos || {}));
  if (!res.r) { cont.dataset.estado = 'error'; return montar(cont, aviso('error', TEXTO_FALLA[res.falla] || 'No pudimos conectar.', 'FALLA_' + res.falla)); }
  if (ctx.revisarFinSesion(res.r)) return;
  if (!res.r.success) { cont.dataset.estado = 'error'; return montar(cont, avisoBackend(res.r)); }
  cont.dataset.estado = 'ok';
  pintar(res.r.datos || {});
}

// Escritura con confirmación del resultado (mismo operacion_id si hay que reintentar).
async function escribir(ctx, accion, campos, zAviso, alTerminar) {
  const res = await ops.ejecutar(ctx.base(TIPO), accion, campos);
  if (res.sinConfirmar) return montar(zAviso, aviso('error', 'No pudimos confirmar si se guardó. Tocá el botón de nuevo: no se duplica.'));
  if (ctx.revisarFinSesion(res.r)) return;
  if (!res.r.success) return montar(zAviso, avisoBackend(res.r));
  toast(res.r.mensaje || 'Listo.');
  alTerminar(res.r);
}

export function vistaStock(ctx, cont, partes) {
  if (partes[1]) return vistaProducto(ctx, cont, Number(partes[1]));
  const cuerpo = el('div', { class: 'stack', id: 'stock-cuerpo', 'data-estado': 'cargando' }, el('p', { class: 'muted', text: 'Cargando…' }));
  montar(cont, el('div', { class: 'card-head' }, el('div', null, el('h1', { class: 'section-title', text: 'Stock' }),
    el('p', { class: 'muted', text: 'Pizza lista, bizcochos, bandejitas y lo que se marque para controlar. El pan y las facturas no se controlan.' }))), cuerpo);
  const recargar = () => vistaStock(ctx, cont, ['stock']);
  leer(ctx, cuerpo, 'stock_ver', {}, (d) => {
    const prods = d.productos || [], pend = d.pendientes || [], cat = d.catalogo || [];
    montar(cuerpo,
      // Pendientes
      el('div', { class: 'card stack', id: 'stock-pendientes', 'data-cantidad': String(pend.length) },
        el('div', { class: 'card-head' }, el('h2', { text: 'Pendientes' }), el('span', { class: 'spacer' }), el('span', { class: 'chip ' + (pend.length ? 'warn' : 'ok'), text: pend.length ? String(pend.length) : 'Nada pendiente' })),
        !pend.length ? el('p', { class: 'muted small', text: 'Cuando algo no cierra (un conteo que no coincide, stock en negativo) aparece acá para resolverlo en el momento.' })
          : el('div', { class: 'stack' }, pend.map(p => el('div', { class: 'card stack', 'data-pendiente': p.pendiente_id || 'negativo' },
            el('div', { class: 'row' }, el('strong', { text: p.producto }), el('span', { class: 'spacer' }), el('span', { class: 'muted small', text: fechaHora(p.fecha) })),
            el('p', { class: 'small', text: p.detalle }),
            el('div', { class: 'row' }, p.pendiente_id ? botonResolver(ctx, p, recargar) : el('span', { class: 'chip off', text: 'Contá y cargá el conteo' })))))),
      // Productos
      el('div', { class: 'card stack', id: 'stock-productos' },
        el('div', { class: 'card-head' }, el('h2', { text: 'Productos' })),
        !prods.length ? el('p', { class: 'muted', text: 'Todavía no hay productos con control de stock. Marcalos abajo, en "Qué productos se controlan".' })
          : el('div', { class: 'stack' }, prods.map(p => el('div', { class: 'card stack', 'data-producto': String(p.producto_id), 'data-stock': String(p.stock) },
            el('div', { class: 'row' }, el('a', { href: '#/admin/stock/' + p.producto_id }, el('strong', { text: p.producto })), el('span', { class: 'spacer' }),
              el('span', { class: 'chip ' + (p.stock < 0 ? 'off' : 'gold'), 'data-cantidad': '1', text: fnum(p.stock) + ' ' + uTxt(p.unidad) })),
            el('p', { class: 'muted small', text: p.ultimo_conteo ? 'Último conteo: ' + fnum(p.ultimo_conteo.cantidad) + ' el ' + fechaHora(p.ultimo_conteo.fecha) : 'Sin conteo todavía' }),
            el('div', { class: 'row' }, botonMov(ctx, p, 'entrada', recargar), botonMov(ctx, p, 'conteo', recargar),
              el('a', { class: 'btn btn-ghost btn-sm', href: '#/admin/stock/' + p.producto_id }, 'Ver movimientos'))))),
        el('p', { class: 'muted small', text: d.manana_cerrada ? 'La planilla de mañana ya está cerrada: sus pedidos ya están descontados.'
          : 'Los pedidos de mañana se descuentan cuando se cierra la planilla (22:30). Los extras se descuentan al registrar la entrega.' })),
      // Configuración
      el('details', { class: 'card stack', id: 'stock-config' }, el('summary', { text: 'Qué productos se controlan' }),
        el('p', { class: 'muted small', text: 'Al activar un producto arranca en 0: después contá lo que hay y cargalo con "Contar".' }),
        el('div', { class: 'stack' }, cat.map(c => el('div', { class: 'row', 'data-config': String(c.producto_id) },
          el('span', null, el('strong', { text: c.producto }), el('span', { class: 'muted small', text: ' · ' + c.categoria + (c.unidad ? ' · ' + uTxt(c.unidad) : '') })),
          el('span', { class: 'spacer' }), botonConfig(ctx, c, recargar))))));
  });
}

function botonConfig(ctx, c, recargar) {
  const b = el('button', { type: 'button', class: 'btn btn-sm ' + (c.controla ? 'btn-ghost' : 'btn-primary'), 'data-accion': c.controla ? 'quitar' : 'activar' }, c.controla ? 'Dejar de controlar' : 'Controlar stock');
  const z = el('span');
  b.addEventListener('click', conBloqueo(b, () => escribir(ctx, 'stock_config', { producto_id: c.producto_id, controla: !c.controla }, z, recargar), 'Guardando…'));
  return el('span', null, b, z);
}

function botonMov(ctx, p, tipo, recargar) {
  const b = el('button', { type: 'button', class: 'btn btn-sm ' + (tipo === 'entrada' ? 'btn-gold' : 'btn-ghost'), 'data-accion': tipo }, tipo === 'entrada' ? 'Entró' : 'Contar');
  b.addEventListener('click', () => abrirMov(ctx, p, tipo, recargar));
  return b;
}

function abrirMov(ctx, p, tipo, recargar) {
  const iCant = el('input', { class: 'input', id: 'stk-cantidad', type: 'text', inputmode: 'decimal', placeholder: tipo === 'entrada' ? 'Cuántos entraron' : 'Cuántos hay ahora' });
  const iNota = el('input', { class: 'input', id: 'stk-nota', type: 'text', maxlength: '200', placeholder: 'Opcional' });
  const zAviso = el('div');
  const bOk = el('button', { type: 'button', class: 'btn btn-primary', id: 'stk-guardar' }, tipo === 'entrada' ? 'Sumar al stock' : 'Guardar conteo');
  const m = modal((tipo === 'entrada' ? 'Entró stock — ' : 'Contar — ') + p.producto, el('div', { class: 'stack' },
    el('p', { class: 'muted', text: 'Según el sistema hay ' + fnum(p.stock) + ' ' + uTxt(p.unidad) + '.' }),
    el('div', { class: 'field' }, el('label', { for: 'stk-cantidad', text: tipo === 'entrada' ? 'Cantidad que entró (' + uTxt(p.unidad) + ')' : 'Cantidad que hay de verdad (' + uTxt(p.unidad) + ')' }), iCant),
    el('div', { class: 'field' }, el('label', { for: 'stk-nota', text: 'Nota' }), iNota),
    tipo === 'conteo' ? el('p', { class: 'muted small', text: 'Si no coincide con el sistema, la diferencia queda en Pendientes para revisar.' }) : null,
    zAviso, bOk));
  bOk.addEventListener('click', conBloqueo(bOk, async () => {
    const n = leerCant(iCant.value);
    if (!(n >= 0) || (tipo === 'entrada' && !(n > 0))) return montar(zAviso, aviso('error', 'Escribí una cantidad válida.'));
    const campos = { producto_id: p.producto_id, cantidad: n };
    if (iNota.value.trim()) campos.nota = iNota.value.trim();
    await escribir(ctx, tipo === 'entrada' ? 'stock_entrada' : 'stock_conteo', campos, zAviso, () => { m.cerrar(); recargar(); });
  }, 'Guardando…'));
}

function botonResolver(ctx, p, recargar) {
  const b = el('button', { type: 'button', class: 'btn btn-sm btn-gold', 'data-accion': 'resolver' }, 'Resolver');
  b.addEventListener('click', () => {
    const iNota = el('input', { class: 'input', id: 'stk-res-nota', type: 'text', maxlength: '300', placeholder: 'Ej: se rompieron 2, se le dieron a Lean sin cargar…' });
    const zAviso = el('div');
    const bOk = el('button', { type: 'button', class: 'btn btn-primary', id: 'stk-res-guardar' }, 'Marcar como resuelto');
    const m = modal('Resolver pendiente — ' + p.producto, el('div', { class: 'stack' }, el('p', { text: p.detalle }),
      el('div', { class: 'field' }, el('label', { for: 'stk-res-nota', text: '¿Qué pasó y qué se hizo?' }), iNota), zAviso, bOk));
    bOk.addEventListener('click', conBloqueo(bOk, async () => {
      if (iNota.value.trim().length < 3) return montar(zAviso, aviso('error', 'Escribí qué se hizo.'));
      await escribir(ctx, 'stock_resolver', { pendiente_id: p.pendiente_id, nota: iNota.value.trim() }, zAviso, () => { m.cerrar(); recargar(); });
    }, 'Guardando…'));
  });
  return b;
}

function vistaProducto(ctx, cont, pid) {
  const cuerpo = el('div', { class: 'stack', id: 'stock-producto', 'data-estado': 'cargando' }, el('p', { class: 'muted', text: 'Cargando…' }));
  montar(cont, el('a', { class: 'btn btn-ghost btn-sm back-link', href: '#/admin/stock', id: 'stock-volver' }, 'Volver a Stock'), cuerpo);
  if (!Number.isInteger(pid) || pid <= 0) return montar(cuerpo, aviso('error', 'Producto inválido.'));
  leer(ctx, cuerpo, 'stock_producto', { producto_id: pid }, (d) => {
    const p = d.producto || {}; const mv = p.movimientos || [];
    montar(cuerpo,
      el('div', { class: 'card stack' }, el('div', { class: 'card-head' }, el('h1', { class: 'section-title', text: p.producto }), el('span', { class: 'spacer' }),
        el('span', { class: 'chip ' + (p.stock < 0 ? 'off' : 'gold'), text: 'Hay ' + fnum(p.stock) + ' ' + uTxt(p.unidad) })),
        el('p', { class: 'muted small', text: (p.ultimo_conteo ? 'Desde el último conteo (' + fechaHora(p.ultimo_conteo.fecha) + ', había ' + fnum(p.ultimo_conteo.cantidad) + ')' : 'Desde que se empezó a controlar')
          + ': entraron ' + fnum(p.entradas) + ', salieron ' + fnum(p.pedidos) + ' en pedidos y ' + fnum(p.extras) + ' en extras.' }),
        el('div', { class: 'row' }, botonMov(ctx, p, 'entrada', () => vistaProducto(ctx, cont, pid)), botonMov(ctx, p, 'conteo', () => vistaProducto(ctx, cont, pid)))),
      el('h3', { text: 'Movimientos desde el último conteo' }),
      !mv.length ? el('p', { class: 'muted', text: 'Sin movimientos.' }) : el('div', { class: 'stack', id: 'stock-movs' }, mv.map(x => el('div', { class: 'row', 'data-tipo': x.tipo },
        el('span', null, el('span', { text: x.texto }), x.tipo === 'pedidos' ? null : el('span', { class: 'muted small', text: ' · ' + fechaHora(x.fecha) })),
        el('span', { class: 'spacer' }), el('strong', { text: x.cantidad === null ? '' : (x.cantidad > 0 ? '+' : '') + fnum(x.cantidad) })))));
  });
}
