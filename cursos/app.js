const datos = CONFIG.firebase ? crearDatosFirebase(CONFIG) : crearDatosDemo();
const app = document.getElementById('app');
const dialogo = document.getElementById('dialogo');

let sesion = null;
let db = null;
let vistaPrevia = false; // administración mirando un curso como lo ve una persona
const filtros = { texto: '', curso: '' };

// Texto seguro --------------------------------------------------------

class Html { constructor(texto) { this.texto = texto; } }
const escapar = (valor) => String(valor ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const aTexto = (valor) => {
  if (valor instanceof Html) return valor.texto;
  if (Array.isArray(valor)) return valor.map(aTexto).join('');
  return valor === false ? '' : escapar(valor);
};
// Todo valor que entra en html`` se escapa, salvo que ya sea html``.
const html = (partes, ...valores) => new Html(partes.reduce((r, p, i) => r + aTexto(valores[i - 1]) + p));

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

function haceCuanto(fecha) {
  const inicio = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dias = Math.round((inicio(new Date()) - inicio(new Date(fecha))) / 864e5);
  if (dias <= 0) return 'hoy';
  if (dias === 1) return 'ayer';
  if (dias < 30) return `hace ${dias} días`;
  return `el ${new Date(fecha).toLocaleDateString('es-AR')}`;
}

function enlaceSeguro(texto) {
  try {
    const url = new URL(texto);
    return url.protocol === 'https:' ? url : null;
  } catch { return null; }
}

// Convierte el enlace que se copia de cada servicio en el que se puede reproducir acá.
function videoParaMostrar(texto) {
  const url = enlaceSeguro(texto);
  if (!url) return null;
  const host = url.hostname.replace(/^(www|m)\./, '');
  const tramos = url.pathname.split('/').filter(Boolean);
  if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const id = host === 'youtu.be' ? tramos[0]
      : url.searchParams.get('v') || (['embed', 'shorts', 'live'].includes(tramos[0]) && tramos[1]);
    return /^[\w-]{11}$/.test(id || '') ? `https://www.youtube-nocookie.com/embed/${id}?rel=0` : null;
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const i = tramos.findIndex((t) => /^\d+$/.test(t));
    if (i < 0) return null;
    const privado = url.searchParams.get('h') || tramos[i + 1];
    return `https://player.vimeo.com/video/${tramos[i]}${/^\w+$/.test(privado || '') ? `?h=${privado}` : ''}`;
  }
  if (host === 'iframe.mediadelivery.net' || host === 'player.mediadelivery.net') {
    return ['embed', 'play'].includes(tramos[0]) && /^\d+$/.test(tramos[1]) && /^[\w-]+$/.test(tramos[2] || '')
      ? `https://${host}/embed/${tramos[1]}/${tramos[2]}` : null;
  }
  if (host === 'drive.google.com') {
    const id = tramos[0] === 'file' ? tramos[2] : url.searchParams.get('id');
    return /^[\w-]+$/.test(id || '') ? `https://drive.google.com/file/d/${id}/preview` : null;
  }
  if (host === 'loom.com') {
    return /^\w+$/.test(tramos[1] || '') ? `https://www.loom.com/embed/${tramos[1]}` : null;
  }
  return null;
}

// Consultas sobre lo cargado -------------------------------------------

const porId = (tabla, id) => db[tabla].find((f) => f.id === id);
const modulosDe = (cursoId) => db.modulos.filter((m) => m.curso_id === cursoId);
const leccionesDe = (moduloId) => db.lecciones.filter((l) => l.modulo_id === moduloId);
const leccionesDelCurso = (cursoId) => modulosDe(cursoId).flatMap((m) => leccionesDe(m.id));
const cursosDe = (personaId) => db.cursos.filter((c) => db.accesos.some((a) => a.persona_id === personaId && a.curso_id === c.id));
const hechasPor = (personaId) => new Map(db.progreso.filter((p) => p.persona_id === personaId).map((p) => [p.leccion_id, p.completada_en]));

function avance(personaId, cursoId) {
  const lecciones = leccionesDelCurso(cursoId);
  const hechas = hechasPor(personaId);
  const listas = lecciones.filter((l) => hechas.has(l.id)).length;
  return { listas, total: lecciones.length, parte: lecciones.length ? Math.round((listas / lecciones.length) * 100) : 0 };
}

// Piezas ----------------------------------------------------------------

const barra = ({ listas, total, parte }, nombre) => html`
  <div class="avance">
    <div class="barra" role="progressbar" aria-label="${nombre}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${parte}"><i style="width:${parte}%"></i></div>
    <span>${total ? `${listas} de ${total}` : 'Sin clases'}</span>
  </div>`;

const marco = (contenido, seccion) => html`
  ${datos.demo && html`<div class="cinta">
    <span>Demo con personas y cursos inventados. Lo que cambies queda solo en este navegador.</span>
    <button data-accion="demo-rol">${sesion.rol === 'admin' ? 'Ver como Ana' : 'Volver a administrar'}</button>
    <button data-accion="demo-reiniciar">Reiniciar</button>
  </div>`}
  <header>
    <a class="marca" href="#inicio">Freedom Project</a>
    ${sesion.rol === 'admin' && html`<nav>
      <a href="#personas" ${seccion === 'personas' && html`aria-current="page"`}>Personas</a>
      <a href="#cursos" ${seccion === 'cursos' && html`aria-current="page"`}>Cursos</a>
    </nav>`}
    <button class="suave salir" data-accion="salir">Salir</button>
  </header>
  <main>${contenido}</main>
  <footer>Freedom Project - Luciana Espagnac</footer>`;

const puerta = (contenido) => html`<div class="puerta"><div class="puerta-caja">
  <p class="marca">Freedom Project</p>${contenido}</div></div>`;

// Vistas: entrada ---------------------------------------------------------

const vistaEntrar = () => puerta(datos.demo ? html`
  <h1>Tus cursos, en un solo lugar</h1>
  <p>Esto es una demo. Elegí cómo querés entrar.</p>
  <button data-accion="demo-entrar" data-id="admin">Entrar como administradora</button>
  <button class="borde" data-accion="demo-entrar" data-id="ana">Entrar como Ana, que hace un curso</button>` : html`
  <h1>Entrá a tus cursos</h1>
  <form data-form="entrar">
    <label>Email<input id="entrar-email" name="email" type="email" autocomplete="username" required></label>
    <label>Contraseña<input id="entrar-clave" name="clave" type="password" autocomplete="current-password" required></label>
    <p class="error" role="alert"></p>
    <button>Entrar</button>
    <button type="button" class="suave" data-accion="olvide">Olvidé mi contraseña</button>
  </form>`);

const vistaInvitacion = (codigo, invitacion) => puerta(invitacion ? html`
  <h1>Hola, ${invitacion.nombre}</h1>
  <p>Creá tu contraseña para entrar a tus cursos.</p>
  <form data-form="invitacion" data-codigo="${codigo}">
    <label>Tu email<input id="inv-email" name="email" type="email" autocomplete="username" value="${invitacion.email}" readonly></label>
    <label>Contraseña<input id="inv-clave" name="clave" type="password" autocomplete="new-password" minlength="8" required aria-describedby="inv-nota"></label>
    <p class="nota" id="inv-nota">Mínimo 8 caracteres.</p>
    <p class="error" role="alert"></p>
    <button>Crear contraseña y entrar</button>
    ${!datos.demo && html`<button type="button" class="suave" data-accion="olvide">Olvidé mi contraseña</button>`}
  </form>` : html`
  <h1>Este enlace ya no sirve</h1>
  <p>Puede que ya lo hayas usado o que haya vencido. Si ya creaste tu contraseña, entrá con tu email. Si no, pedile a Luciana un enlace nuevo.</p>
  <a class="boton" href="#inicio">Ir a la entrada</a>`);

// Vistas: administración -----------------------------------------------------

function vistaPersonas() {
  const busqueda = filtros.texto.trim().toLowerCase();
  const visibles = db.personas.filter((p) => `${p.nombre} ${p.email}`.toLowerCase().includes(busqueda)
    && (!filtros.curso || cursosDe(p.id).some((c) => c.id === filtros.curso)));
  return marco(html`
    <div class="titulo"><h1>Personas</h1><button data-accion="nueva-persona">Dar acceso a alguien</button></div>
    ${db.personas.length ? html`
      <div class="filtros">
        <input id="buscar" type="search" placeholder="Buscar por nombre o email" aria-label="Buscar por nombre o email" value="${filtros.texto}">
        <select id="filtro-curso" aria-label="Filtrar por curso"><option value="">Todos los cursos</option>
          ${db.cursos.map((c) => html`<option value="${c.id}" ${c.id === filtros.curso && html`selected`}>${c.titulo}</option>`)}</select>
      </div>
      <ul class="lista">${visibles.map((p) => html`<li class="persona">
        <div><a class="nombre" href="#persona-${p.id}">${p.nombre}</a>
          <p class="nota">${p.user_id
            ? p.ultimo_ingreso ? `Último ingreso ${haceCuanto(p.ultimo_ingreso)}` : 'Todavía no volvió a entrar'
            : 'Todavía no creó su contraseña'}</p></div>
        <div class="cursos-persona">${cursosDe(p.id).map((c) => html`<div><span>${c.titulo}</span>${barra(avance(p.id, c.id), c.titulo)}</div>`)}
          ${!cursosDe(p.id).length && html`<p class="nota">Sin cursos asignados</p>`}</div>
      </li>`)}</ul>
      ${!visibles.length && html`<p class="vacio">Nadie coincide con esa búsqueda.</p>`}`
    : html`<p class="vacio">Todavía no hay nadie. Cuando des acceso a alguien, vas a ver acá cuánto avanzó en cada curso.</p>`}`, 'personas');
}

function vistaPersona(persona) {
  const hechas = hechasPor(persona.id);
  const suyos = cursosDe(persona.id);
  return marco(html`
    <a class="volver" href="#personas">Volver a Personas</a>
    <div class="titulo"><div><h1>${persona.nombre}</h1><p class="nota">${persona.email}</p></div>
      ${persona.user_id ? html`<button data-accion="recuperar" data-id="${persona.id}">Mandar email para cambiar la contraseña</button>`
        : html`<button data-accion="invitar" data-id="${persona.id}">Crear enlace de invitación</button>`}</div>
    <section><h2>A qué cursos puede entrar</h2>
      ${db.cursos.length ? db.cursos.map((c) => html`<label class="tilde"><input type="checkbox" data-acceso="${c.id}" data-id="${persona.id}" ${suyos.includes(c) && html`checked`}>
        <span>${c.titulo}${!c.publicado && html` <em>(borrador: no lo ve hasta que lo publiques)</em>`}</span></label>`) : html`<p class="nota">Todavía no cargaste cursos.</p>`}</section>
    ${suyos.map((c) => html`<section><h2>${c.titulo}</h2>${barra(avance(persona.id, c.id), c.titulo)}
      ${modulosDe(c.id).map((m) => html`<h3>${m.titulo}</h3><ul class="clases">${leccionesDe(m.id).map((l) => html`
        <li class="${hechas.has(l.id) ? 'hecha' : ''}"><span>${l.titulo}</span><span class="nota">${hechas.has(l.id) ? `Completada ${haceCuanto(hechas.get(l.id))}` : 'Pendiente'}</span></li>`)}</ul>`)}</section>`)}
    <button class="suave peligro" data-accion="borrar-persona" data-id="${persona.id}">Quitar a ${persona.nombre} de la plataforma</button>`, 'personas');
}

const vistaCursos = () => marco(html`
  <div class="titulo"><h1>Cursos</h1><button data-accion="nuevo-curso">Crear curso</button></div>
  ${db.cursos.length ? html`<ul class="lista">${db.cursos.map((c) => html`<li class="curso-fila">
    <div><a class="nombre" href="#curso-${c.id}">${c.titulo}</a><p class="nota">${plural(leccionesDelCurso(c.id).length, 'clase', 'clases')} · ${plural(db.accesos.filter((a) => a.curso_id === c.id).length, 'persona', 'personas')} con acceso</p></div>
    <span class="estado ${c.publicado ? 'publicado' : ''}">${c.publicado ? 'Publicado' : 'Borrador'}</span></li>`)}</ul>`
  : html`<p class="vacio">Todavía no hay cursos. Creá el primero, sumale módulos y pegá el enlace de cada video.</p>`}`, 'cursos');

const flechas = (tabla, id, i, total) => html`
  <button class="icono" data-accion="mover" data-tabla="${tabla}" data-id="${id}" data-paso="-1" aria-label="Subir" ${i === 0 && html`disabled`}>↑</button>
  <button class="icono" data-accion="mover" data-tabla="${tabla}" data-id="${id}" data-paso="1" aria-label="Bajar" ${i === total - 1 && html`disabled`}>↓</button>`;

function vistaCurso(curso) {
  const modulos = modulosDe(curso.id);
  return marco(html`
    <a class="volver" href="#cursos">Volver a Cursos</a>
    <div class="titulo"><div><h1>${curso.titulo}</h1><p>${curso.descripcion}</p></div></div>
    <div class="acciones">
      <button data-accion="publicar" data-id="${curso.id}">${curso.publicado ? 'Pasar a borrador' : 'Publicar'}</button>
      <button class="borde" data-accion="vista-previa" data-id="${curso.id}">Ver como lo ven</button>
      <button class="borde" data-accion="editar-curso" data-id="${curso.id}">Editar título y descripción</button>
    </div>
    <p class="nota">${curso.publicado ? 'Está publicado: lo ven las personas con acceso.' : 'Es un borrador: solo lo ves vos.'}</p>
    ${modulos.map((m, i) => { const lecciones = leccionesDe(m.id); return html`<section>
      <div class="fila"><h2>${m.titulo}</h2><div class="herramientas">${flechas('modulos', m.id, i, modulos.length)}
        <button class="suave" data-accion="editar-modulo" data-id="${m.id}">Editar</button></div></div>
      <ul class="clases">${lecciones.map((l, j) => html`<li><div><span>${l.titulo}</span>
        <p class="nota">${[l.minutos && `${l.minutos} min`, l.video_url ? 'Con video' : 'Falta el video', l.material_url && 'Con material'].filter(Boolean).join(' · ')}</p></div>
        <div class="herramientas">${flechas('lecciones', l.id, j, lecciones.length)}<button class="suave" data-accion="editar-leccion" data-id="${l.id}">Editar</button></div></li>`)}</ul>
      <button class="borde" data-accion="nueva-leccion" data-id="${m.id}">Agregar clase</button></section>`; })}
    <button data-accion="nuevo-modulo" data-id="${curso.id}">Agregar módulo</button>
    <button class="suave peligro" data-accion="borrar-curso" data-id="${curso.id}">Borrar este curso</button>`, 'cursos');
}

// Vistas: persona que hace los cursos --------------------------------------------

function siguientePendiente(cursoId) {
  const hechas = hechasPor(sesion.id);
  return leccionesDelCurso(cursoId).find((l) => !hechas.has(l.id));
}

const vistaMisCursos = () => marco(html`
  <div class="bienvenida"><h1>Hola, ${sesion.nombre.split(' ')[0]}</h1><p>${db.cursos.length ? 'Seguí desde donde dejaste.' : 'Todavía no tenés cursos habilitados. Si te parece un error, escribile a Luciana.'}</p></div>
  <div class="mis-cursos">${db.cursos.map((c) => {
    const a = avance(sesion.id, c.id);
    const sigue = siguientePendiente(c.id);
    const destino = sigue || leccionesDelCurso(c.id)[0];
    return html`<article><h2>${c.titulo}</h2><p>${c.descripcion}</p>${barra(a, c.titulo)}
      ${destino ? html`<a class="boton" href="#clase-${destino.id}">${!sigue ? 'Volver a ver' : a.listas ? 'Seguir' : 'Empezar'}</a>
        <p class="nota">${sigue ? `Te toca: ${sigue.titulo}` : '¡Completaste todo el curso!'}</p>` : html`<p class="nota">Las clases se publican pronto.</p>`}</article>`;
  })}</div>`);

function reproductor(leccion) {
  const video = videoParaMostrar(leccion.video_url);
  if (video && !window.SIN_REPRODUCTOR) {
    return html`<div class="video"><iframe src="${video}" title="${leccion.titulo}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`;
  }
  return html`<div class="video sin-video"><p>${video ? 'El video está cargado. En esta demo no se puede reproducir; en tu plataforma se ve acá.'
    : datos.demo ? 'Acá se ve tu video.' : 'El video de esta clase todavía no está disponible.'}</p></div>`;
}

function vistaClase(leccion) {
  const curso = porId('cursos', porId('modulos', leccion.modulo_id).curso_id);
  const todas = leccionesDelCurso(curso.id);
  const i = todas.indexOf(leccion);
  const hechas = hechasPor(sesion.id);
  const lista = hechas.has(leccion.id);
  const material = enlaceSeguro(leccion.material_url);
  return marco(html`
    ${vistaPrevia ? html`<div class="previa"><span>Así lo ve una persona con acceso. Acá no se guarda progreso.</span><a class="boton" href="#curso-${curso.id}">Volver a editar</a></div>`
      : html`<a class="volver" href="#inicio">Volver a mis cursos</a>`}
    <div class="aula"><div class="clase">
      ${reproductor(leccion)}
      <h1>${leccion.titulo}</h1>
      ${leccion.descripcion && html`<p class="descripcion">${leccion.descripcion}</p>`}
      ${material && html`<p><a href="${material.href}" target="_blank" rel="noopener">Abrir el material de la clase</a></p>`}
      <div class="acciones">
        ${!vistaPrevia && html`<button data-accion="completar" data-id="${leccion.id}" class="${lista ? 'borde' : ''}">${lista ? 'Marcar como pendiente' : todas[i + 1] ? 'Completar y seguir' : 'Completar clase'}</button>`}
        ${todas[i - 1] && html`<a class="boton borde" href="#clase-${todas[i - 1].id}">Anterior</a>`}
        ${todas[i + 1] && html`<a class="boton borde" href="#clase-${todas[i + 1].id}">Siguiente</a>`}
      </div></div>
      <aside><h2>${curso.titulo}</h2>${!vistaPrevia && barra(avance(sesion.id, curso.id), curso.titulo)}
        ${modulosDe(curso.id).map((m) => html`<h3>${m.titulo}</h3><ul class="clases indice">${leccionesDe(m.id).map((l) => html`
          <li class="${hechas.has(l.id) ? 'hecha' : ''}"><a href="#clase-${l.id}" ${l === leccion && html`aria-current="true"`}>${l.titulo}${hechas.has(l.id) && html`<span class="oculto"> (completada)</span>`}</a>${l.minutos && html`<span class="nota">${l.minutos} min</span>`}</li>`)}</ul>`)}</aside></div>`, 'cursos');
}

// Dibujar según la dirección (#personas, #curso-ID, #clase-ID...) -------------------

function vistaActual() {
  const [, nombre, id] = location.hash.match(/^#([a-z]+)(?:-(.+))?$/) || [];
  if (nombre !== 'clase') vistaPrevia = false;
  const admin = sesion.rol === 'admin';
  if (nombre === 'clase' && porId('lecciones', id) && (!admin || vistaPrevia)) return vistaClase(porId('lecciones', id));
  if (!admin) return vistaMisCursos();
  if (nombre === 'persona' && porId('personas', id)) return vistaPersona(porId('personas', id));
  if (nombre === 'curso' && porId('cursos', id)) return vistaCurso(porId('cursos', id));
  return nombre === 'cursos' ? vistaCursos() : vistaPersonas();
}

function dibujar() {
  app.innerHTML = aTexto(!sesion ? vistaEntrar()
    : sesion.rol === 'sin-acceso' ? puerta(html`<h1>Tu cuenta no tiene cursos</h1><p>Pedile a Luciana un enlace de invitación.</p><button data-accion="salir">Salir</button>`)
    : vistaActual());
}

async function refrescar() {
  db = sesion && sesion.rol !== 'sin-acceso' ? await datos.cargar() : null;
  dibujar();
}

async function iniciar() {
  const codigo = location.hash.match(/^#invitacion-(\w+)$/)?.[1];
  if (codigo) {
    app.innerHTML = aTexto(vistaInvitacion(codigo, await datos.verInvitacion(codigo)));
    return;
  }
  sesion = await datos.sesion();
  await refrescar();
}

// Avisos y diálogos ----------------------------------------------------------------

let relojAviso;
function avisar(texto) {
  const aviso = document.getElementById('aviso');
  aviso.textContent = texto;
  clearTimeout(relojAviso);
  relojAviso = setTimeout(() => { aviso.textContent = ''; }, 4000);
}

function mensajeDe(error) {
  console.error(error);
  return {
    'auth/invalid-credential': 'El email o la contraseña no coinciden.',
    'auth/wrong-password': 'El email o la contraseña no coinciden.',
    'auth/user-not-found': 'El email o la contraseña no coinciden.',
    'auth/weak-password': 'Esa contraseña es muy fácil. Probá con una más larga.',
    'auth/invalid-email': 'Ese email no parece válido.',
    'auth/too-many-requests': 'Hubo muchos intentos seguidos. Esperá unos minutos y probá de nuevo.',
    'auth/network-request-failed': 'No hay conexión. Revisá internet y probá de nuevo.',
    unavailable: 'No hay conexión. Revisá internet y probá de nuevo.',
    'permission-denied': 'Esta cuenta no tiene permiso para hacer eso.',
    'resource-exhausted': 'La plataforma llegó al límite gratis de hoy. Probá de nuevo mañana.',
  }[error.code] || (error.code ? 'Algo falló. Probá de nuevo.' : error.message);
}

function abrirDialogo(contenido) {
  dialogo.innerHTML = aTexto(contenido);
  if (!dialogo.open) dialogo.showModal();
}

// Abre un formulario; al guardar llama a alGuardar con los valores.
let alGuardar = null;
function abrirFormulario(titulo, campos, guardar, { boton = 'Guardar', borrar } = {}) {
  alGuardar = guardar;
  abrirDialogo(html`<form data-form="dialogo"><h2>${titulo}</h2>${campos}
    <p class="error" role="alert"></p>
    <div class="acciones"><button>${boton}</button><button type="button" class="borde" data-accion="cerrar">Cancelar</button>
    ${borrar && html`<button type="button" class="suave peligro" data-accion="${borrar.accion}" data-id="${borrar.id}">Borrar</button>`}</div></form>`);
}

function confirmar(titulo, texto, boton, hacer) {
  abrirFormulario(titulo, html`<p>${texto}</p>`, hacer, { boton });
}

const campo = (etiqueta, nombre, valor, extra = html``) => html`<label>${etiqueta}<input id="d-${nombre}" name="${nombre}" value="${valor}" ${extra}></label>`;
const campoLargo = (etiqueta, nombre, valor) => html`<label>${etiqueta}<textarea id="d-${nombre}" name="${nombre}" rows="4">${valor}</textarea></label>`;

async function mostrarInvitacion(persona) {
  const codigo = await datos.invitar(persona);
  const enlace = `${location.href.split('#')[0]}#invitacion-${codigo}`;
  const mensaje = `¡Hola, ${persona.nombre.split(' ')[0]}! Ya tenés tu acceso a los cursos. Entrá a este enlace y creá tu contraseña: ${enlace}`;
  await refrescar();
  abrirDialogo(html`<h2>Enlace para ${persona.nombre}</h2>
    <p>Mandáselo por WhatsApp o por donde hablen. Es personal, sirve una sola vez y vence en 30 días.</p>
    ${datos.demo && html`<p class="nota">En esta demo el enlace es de muestra.</p>`}
    <textarea id="mensaje-invitacion" rows="5" readonly aria-label="Mensaje con el enlace">${mensaje}</textarea>
    <div class="acciones"><button data-accion="copiar">Copiar mensaje</button>
    <a class="boton borde" href="https://wa.me/?text=${encodeURIComponent(mensaje)}" target="_blank" rel="noopener">Abrir WhatsApp</a>
    <button class="borde" data-accion="cerrar">Listo</button></div>`);
}

function formularioLeccion(leccion, moduloId) {
  abrirFormulario(leccion ? 'Editar clase' : 'Nueva clase', html`
    ${campo('Título', 'titulo', leccion?.titulo, html`required`)}
    ${campo('Enlace del video', 'video_url', leccion?.video_url, html`type="url" placeholder="https://" aria-describedby="d-video-nota"`)}
    <p class="nota" id="d-video-nota">Subí el video a YouTube (como "No listado"), Vimeo, Bunny, Google Drive o Loom y pegá acá el enlace. Podés dejarlo vacío y completarlo después.</p>
    ${campoLargo('Descripción o tarea', 'descripcion', leccion?.descripcion)}
    ${campo('Enlace al material (opcional)', 'material_url', leccion?.material_url, html`type="url" placeholder="https://"`)}
    ${campo('Duración en minutos (opcional)', 'minutos', leccion?.minutos, html`type="number" min="1" max="600"`)}`,
  async (valores) => {
    if (valores.video_url && !videoParaMostrar(valores.video_url)) throw new Error('No reconozco ese enlace de video. Copialo de YouTube, Vimeo, Bunny, Google Drive o Loom.');
    if (valores.material_url && !enlaceSeguro(valores.material_url)) throw new Error('El enlace del material tiene que empezar con https://');
    const fila = { ...valores, minutos: valores.minutos ? Number(valores.minutos) : null };
    if (leccion) await datos.cambiar('lecciones', leccion.id, fila);
    else await datos.crear('lecciones', { ...fila, modulo_id: moduloId });
  }, { borrar: leccion && { accion: 'borrar-leccion', id: leccion.id } });
}

const formularioCurso = (curso) => abrirFormulario(curso ? 'Editar curso' : 'Nuevo curso', html`
  ${campo('Título', 'titulo', curso?.titulo, html`required`)}
  ${campoLargo('Descripción', 'descripcion', curso?.descripcion)}`,
async (valores) => {
  if (curso) return void await datos.cambiar('cursos', curso.id, valores);
  const nuevo = await datos.crear('cursos', { ...valores, publicado: false });
  location.hash = `curso-${nuevo.id}`;
});

const formularioModulo = (modulo, cursoId) => abrirFormulario(modulo ? 'Editar módulo' : 'Nuevo módulo',
  campo('Título', 'titulo', modulo?.titulo, html`required`),
  async (valores) => {
    if (modulo) await datos.cambiar('modulos', modulo.id, valores);
    else await datos.crear('modulos', { ...valores, curso_id: cursoId });
  }, { borrar: modulo && { accion: 'borrar-modulo', id: modulo.id } });

// Qué hace cada botón -----------------------------------------------------------------

const acciones = {
  cerrar: () => dialogo.close(),

  async salir() {
    await datos.salir();
    location.hash = 'inicio';
    await iniciar();
  },

  async 'demo-entrar'({ id }) {
    await datos.entrarComo(id);
    location.hash = 'inicio';
    await iniciar();
  },
  'demo-rol': () => acciones['demo-entrar']({ id: sesion.rol === 'admin' ? 'ana' : 'admin' }),
  'demo-reiniciar': () => confirmar('Reiniciar la demo', 'Se borra lo que cargaste en esta demo y vuelven los ejemplos.', 'Reiniciar', async () => {
    await datos.reiniciar();
    location.hash = 'inicio';
    sesion = await datos.sesion();
  }),

  'nueva-persona': () => abrirFormulario('Dar acceso a alguien', html`
    ${campo('Nombre y apellido', 'nombre', '', html`required`)}
    ${campo('Email', 'email', '', html`type="email" required`)}
    <fieldset><legend>Cursos</legend>${db.cursos.map((c) => html`<label class="tilde"><input type="checkbox" name="cursos" value="${c.id}"><span>${c.titulo}</span></label>`)}
    ${!db.cursos.length && html`<p class="nota">Todavía no hay cursos. Podés asignarlos después.</p>`}</fieldset>`,
  async (valores, formulario) => {
    const email = valores.email.toLowerCase();
    if (db.personas.some((p) => p.email === email)) throw new Error('Ya hay una persona con ese email.');
    if (email === sesion.email) throw new Error('Ese es tu email de administración. Usá otro.');
    const persona = await datos.crear('personas', { nombre: valores.nombre, email });
    for (const cursoId of formulario.getAll('cursos')) await datos.darAcceso(persona.id, cursoId, true);
    await mostrarInvitacion(persona);
    return 'seguir-abierto';
  }, { boton: 'Crear acceso' }),

  invitar: ({ id }) => mostrarInvitacion(porId('personas', id)),

  async recuperar({ id }) {
    await datos.recuperar(porId('personas', id).email);
    avisar(datos.demo ? 'En la demo no se mandan emails' : 'Email enviado. Que revise también en spam.');
  },
  async olvide() {
    const email = document.querySelector('.puerta input[name=email]');
    if (!email.reportValidity()) return;
    await datos.recuperar(email.value.trim());
    avisar('Si ese email tiene una cuenta, te llega un enlace para cambiar la contraseña. Revisá también en spam.');
  },

  async copiar() {
    const mensaje = document.getElementById('mensaje-invitacion');
    try {
      await navigator.clipboard.writeText(mensaje.value);
      avisar('Mensaje copiado');
      dialogo.querySelector('[data-accion=copiar]').textContent = 'Copiado';
    } catch {
      mensaje.select();
    }
  },

  'borrar-persona': ({ id }) => confirmar(`Quitar a ${porId('personas', id).nombre}`, 'Pierde el acceso y se borra todo su progreso. No se puede deshacer.', 'Quitar', async () => {
    await datos.borrar('personas', id);
    location.hash = 'personas';
  }),

  'nuevo-curso': () => formularioCurso(),
  'editar-curso': ({ id }) => formularioCurso(porId('cursos', id)),
  'borrar-curso': ({ id }) => confirmar('Borrar el curso', 'Se borran sus módulos, sus clases y el progreso de todas las personas. No se puede deshacer.', 'Borrar curso', async () => {
    await datos.borrar('cursos', id);
    location.hash = 'cursos';
  }),
  async publicar({ id }) {
    const publicado = !porId('cursos', id).publicado;
    await datos.cambiar('cursos', id, { publicado });
    await refrescar();
    avisar(publicado ? 'Curso publicado' : 'El curso volvió a borrador');
  },
  'vista-previa'({ id }) {
    const [primera] = leccionesDelCurso(id);
    if (!primera) return avisar('Agregá al menos una clase para verlo');
    vistaPrevia = true;
    location.hash = `clase-${primera.id}`;
  },

  'nuevo-modulo': ({ id }) => formularioModulo(null, id),
  'editar-modulo': ({ id }) => formularioModulo(porId('modulos', id)),
  'borrar-modulo': ({ id }) => confirmar('Borrar el módulo', 'Se borran también sus clases y el progreso en ellas. No se puede deshacer.', 'Borrar módulo', () => datos.borrar('modulos', id)),
  'nueva-leccion': ({ id }) => formularioLeccion(null, id),
  'editar-leccion': ({ id }) => formularioLeccion(porId('lecciones', id)),
  'borrar-leccion': ({ id }) => confirmar('Borrar la clase', 'Se borra también el progreso en ella. El video sigue donde lo subiste.', 'Borrar clase', () => datos.borrar('lecciones', id)),

  async mover({ tabla, id, paso }) {
    const fila = porId(tabla, id);
    const filas = tabla === 'modulos' ? modulosDe(fila.curso_id) : leccionesDe(fila.modulo_id);
    const i = filas.indexOf(fila);
    filas.splice(i + Number(paso), 0, filas.splice(i, 1)[0]);
    await datos.ordenar(tabla, filas.map((f) => f.id));
    await refrescar();
  },

  async completar({ id }) {
    const si = !hechasPor(sesion.id).has(id);
    await datos.marcar(sesion.id, id, si);
    db = await datos.cargar();
    const todas = leccionesDelCurso(porId('modulos', porId('lecciones', id).modulo_id).curso_id);
    const siguiente = todas[todas.findIndex((l) => l.id === id) + 1];
    if (si && todas.every((l) => hechasPor(sesion.id).has(l.id))) avisar('¡Completaste todo el curso!');
    if (si && siguiente) location.hash = `clase-${siguiente.id}`;
    else dibujar();
  },
};

const formularios = {
  async entrar({ email, clave }) {
    await datos.entrar(email, clave);
    await iniciar();
  },
  async invitacion({ email, clave }, _, formulario) {
    await datos.aceptarInvitacion(formulario.dataset.codigo, email, clave);
    history.replaceState(null, '', '#inicio');
    await iniciar();
  },
  async dialogo(valores, formData) {
    if (await alGuardar(valores, formData) === 'seguir-abierto') return;
    dialogo.close();
    await refrescar();
  },
};

// Mientras algo se guarda, no se acepta otro toque.
let ocupado = false;
async function correr(hacer, alFallar) {
  if (ocupado) return;
  ocupado = true;
  document.body.classList.add('ocupado');
  try { await hacer(); } catch (error) { alFallar(mensajeDe(error)); } finally {
    ocupado = false;
    document.body.classList.remove('ocupado');
  }
}

document.addEventListener('click', (evento) => {
  const boton = evento.target.closest('[data-accion]');
  if (boton) correr(() => acciones[boton.dataset.accion](boton.dataset), avisar);
});

document.addEventListener('submit', (evento) => {
  evento.preventDefault();
  const formulario = evento.target;
  const error = formulario.querySelector('.error');
  error.textContent = '';
  const formData = new FormData(formulario);
  const valores = {};
  for (const [nombre, valor] of formData) {
    if (nombre !== 'cursos') valores[nombre] = nombre === 'clave' ? valor : valor.trim();
  }
  correr(() => formularios[formulario.dataset.form](valores, formData, formulario), (mensaje) => { error.textContent = mensaje; });
});

document.addEventListener('change', (evento) => {
  const { id, checked, value, dataset } = evento.target;
  if (dataset.acceso) {
    correr(async () => {
      await datos.darAcceso(dataset.id, dataset.acceso, checked);
      await refrescar();
      avisar(checked ? 'Acceso habilitado' : 'Acceso quitado. Su progreso queda guardado.');
    }, (mensaje) => { dibujar(); avisar(mensaje); });
  }
  if (id === 'filtro-curso') { filtros.curso = value; dibujar(); }
});

document.addEventListener('input', (evento) => {
  if (evento.target.id !== 'buscar') return;
  filtros.texto = evento.target.value;
  const cursor = evento.target.selectionStart;
  dibujar();
  const buscador = document.getElementById('buscar');
  buscador.focus();
  buscador.setSelectionRange(cursor, cursor);
});

window.addEventListener('hashchange', () => {
  if (location.hash.startsWith('#invitacion-')) correr(iniciar, avisar);
  else if (db || !sesion) { dibujar(); window.scrollTo(0, 0); }
});

iniciar().catch((error) => {
  app.innerHTML = aTexto(puerta(html`<h1>No pudimos abrir la plataforma</h1><p>${mensajeDe(error)}</p><a class="boton" href="">Probar de nuevo</a>`));
});
