// Modo demo: mismos métodos que datos-supabase.js, con datos inventados que
// quedan guardados solo en este navegador.
function crearDatosDemo() {
  const CLAVE = 'freedom-cursos-demo-1';
  const hace = (dias) => new Date(Date.now() - dias * 864e5).toISOString();
  const nuevoId = () => 'n' + Math.random().toString(36).slice(2, 10);

  function inicial() {
    const base = { cursos: [], modulos: [], lecciones: [], personas: [], accesos: [], progreso: [] };
    const agregarCurso = (id, titulo, descripcion, publicado, modulos) => {
      base.cursos.push({ id, titulo, descripcion, publicado, creado_en: hace(60) });
      modulos.forEach(([tituloModulo, lecciones], m) => {
        const modulo_id = `${id}m${m + 1}`;
        base.modulos.push({ id: modulo_id, curso_id: id, titulo: tituloModulo, orden: m });
        lecciones.forEach(([tituloLeccion, minutos], l) => base.lecciones.push({
          id: `${modulo_id}l${l + 1}`, modulo_id, titulo: tituloLeccion, minutos, orden: l,
          descripcion: 'Acá va el texto que acompaña la clase: la idea principal y la tarea para hacer después de verla.',
          video_url: '', material_url: '',
        }));
      });
    };
    agregarCurso('c1', 'De ideas sueltas a una oferta clara',
      'Ordená lo que sabés en un servicio fácil de explicar, con precio y listo para ofrecer.', true, [
        ['Ordená', [['Qué sabés hacer y para quién', 12], ['El problema que resolvés', 15], ['Tu mensaje en una frase', 9]]],
        ['Ofrecé', [['Armá tu oferta paso a paso', 18], ['Ponele precio sin culpa', 14]]],
        ['Vendé', [['A quién escribirle primero', 11], ['La conversación de venta', 20], ['Qué hacer cuando dicen "lo pienso"', 8]]],
      ]);
    agregarCurso('c2', 'Historias que venden',
      'Un sistema simple de historias diarias para que te conozcan, confíen y te escriban.', true, [
        ['La base', [['Por qué las historias venden', 10], ['Tus cinco temas', 13]]],
        ['La práctica', [['Una semana de historias', 16], ['Del "me gusta" al mensaje', 12]]],
      ]);
    const agregarPersona = (id, nombre, ultimo, cursos, hechas) => {
      base.personas.push({
        id, nombre, email: `${id}@example.com`, user_id: ultimo === null ? null : id,
        invitacion: ultimo === null ? 'demo' : null, ultimo_ingreso: ultimo === null ? null : hace(ultimo), creada_en: hace(30),
      });
      cursos.forEach((curso_id) => base.accesos.push({ persona_id: id, curso_id, desde: hace(30) }));
      hechas.forEach((leccion_id, i) => base.progreso.push({ persona_id: id, leccion_id, completada_en: hace(ultimo + hechas.length - i - 1) }));
    };
    agregarPersona('ana', 'Ana Ejemplo', 0, ['c1', 'c2'], ['c1m1l1', 'c1m1l2', 'c1m1l3', 'c1m2l1', 'c1m2l2', 'c2m1l1']);
    agregarPersona('bruno', 'Bruno Ejemplo', 19, ['c1'], ['c1m1l1']);
    agregarPersona('carla', 'Carla Ejemplo', 2, ['c2'], ['c2m1l1', 'c2m1l2', 'c2m2l1', 'c2m2l2']);
    agregarPersona('diana', 'Diana Ejemplo', null, ['c1'], []);
    return { base, sesion: null };
  }

  let estado;
  try { estado = JSON.parse(localStorage.getItem(CLAVE)); } catch { /* sin almacenamiento */ }
  estado ||= inicial();
  const guardar = () => {
    try { localStorage.setItem(CLAVE, JSON.stringify(estado)); } catch { /* sin almacenamiento */ }
  };
  const base = () => estado.base;
  const quitar = (tabla, condicion) => { base()[tabla] = base()[tabla].filter((fila) => !condicion(fila)); };

  return {
    demo: true,

    async sesion() {
      if (!estado.sesion || estado.sesion === 'admin') return estado.sesion && { rol: 'admin' };
      const persona = base().personas.find((p) => p.id === estado.sesion);
      if (!persona) return null;
      persona.ultimo_ingreso = new Date().toISOString();
      guardar();
      return { rol: 'persona', id: persona.id, nombre: persona.nombre };
    },

    async entrarComo(quien) { estado.sesion = quien; guardar(); },
    async reiniciar() { estado = { ...inicial(), sesion: estado.sesion && 'admin' }; guardar(); },
    async salir() { estado.sesion = null; guardar(); },

    async verInvitacion(codigo) {
      return base().personas.find((p) => p.invitacion === codigo) || null;
    },

    async aceptarInvitacion(codigo) {
      const persona = base().personas.find((p) => p.invitacion === codigo);
      if (!persona) throw new Error('La invitación no es válida o ya venció');
      Object.assign(persona, { user_id: persona.id, invitacion: null });
      estado.sesion = persona.id;
      guardar();
    },

    async cargar() {
      const copia = structuredClone(base());
      copia.modulos.sort((a, b) => a.orden - b.orden);
      copia.lecciones.sort((a, b) => a.orden - b.orden);
      copia.personas.sort((a, b) => a.nombre.localeCompare(b.nombre));
      if (estado.sesion === 'admin') return copia;
      const mios = new Set(copia.accesos.filter((a) => a.persona_id === estado.sesion).map((a) => a.curso_id));
      copia.cursos = copia.cursos.filter((c) => c.publicado && mios.has(c.id));
      copia.progreso = copia.progreso.filter((p) => p.persona_id === estado.sesion);
      return copia;
    },

    async crear(tabla, fila) {
      if (tabla === 'personas' && base().personas.some((p) => p.email === fila.email)) {
        throw Object.assign(new Error('duplicado'), { code: '23505' });
      }
      const nueva = { id: nuevoId(), creado_en: new Date().toISOString(), ...fila };
      base()[tabla].push(nueva);
      guardar();
      return nueva;
    },

    async cambiar(tabla, id, cambios) {
      const fila = Object.assign(base()[tabla].find((f) => f.id === id), cambios);
      guardar();
      return fila;
    },

    async borrar(tabla, id) {
      quitar(tabla, (f) => f.id === id);
      const existe = (t, valor) => base()[t].some((f) => f.id === valor);
      quitar('modulos', (m) => !existe('cursos', m.curso_id));
      quitar('lecciones', (l) => !existe('modulos', l.modulo_id));
      quitar('accesos', (a) => !existe('cursos', a.curso_id) || !existe('personas', a.persona_id));
      quitar('progreso', (p) => !existe('lecciones', p.leccion_id) || !existe('personas', p.persona_id));
      guardar();
    },

    async darAcceso(persona_id, curso_id, si) {
      quitar('accesos', (a) => a.persona_id === persona_id && a.curso_id === curso_id);
      if (si) base().accesos.push({ persona_id, curso_id, desde: new Date().toISOString() });
      guardar();
    },

    async marcar(persona_id, leccion_id, si) {
      quitar('progreso', (p) => p.persona_id === persona_id && p.leccion_id === leccion_id);
      if (si) base().progreso.push({ persona_id, leccion_id, completada_en: new Date().toISOString() });
      guardar();
    },

    async invitar(personaId) {
      const persona = base().personas.find((p) => p.id === personaId);
      Object.assign(persona, { invitacion: nuevoId(), user_id: null });
      guardar();
      return persona.invitacion;
    },
  };
}
