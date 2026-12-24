// Acceso a los datos reales. Los permisos se aplican en la base (base-de-datos.sql),
// así que cada consulta devuelve solo lo que esa cuenta puede ver.
function crearDatosSupabase(config) {
  const sb = supabase.createClient(config.supabaseUrl, config.supabaseClave);

  async function pedir(consulta) {
    const { data, error } = await consulta;
    if (error) throw error;
    return data;
  }

  // Supabase devuelve como máximo 1000 filas por pedido.
  async function todas(tabla, ...orden) {
    const filas = [];
    for (let desde = 0; ; desde += 1000) {
      let consulta = sb.from(tabla).select('*');
      for (const columna of orden) consulta = consulta.order(columna);
      const tanda = await pedir(consulta.range(desde, desde + 999));
      filas.push(...tanda);
      if (tanda.length < 1000) return filas;
    }
  }

  return {
    demo: false,

    async sesion() {
      const { data } = await sb.auth.getSession();
      if (!data.session) return null;
      if (await pedir(sb.rpc('es_admin'))) return { rol: 'admin' };
      const [persona] = await pedir(sb.from('personas').select('id, nombre'));
      if (!persona) return { rol: 'sin-acceso' };
      await pedir(sb.rpc('registrar_ingreso'));
      return { rol: 'persona', id: persona.id, nombre: persona.nombre };
    },

    async entrar(email, clave) {
      const { error } = await sb.auth.signInWithPassword({ email, password: clave });
      if (error?.code === 'invalid_credentials') throw new Error('El email o la contraseña no coinciden.');
      if (error) throw error;
    },

    async salir() {
      await sb.auth.signOut({ scope: 'local' });
    },

    async verInvitacion(codigo) {
      const [invitacion] = await pedir(sb.rpc('ver_invitacion', { codigo }));
      return invitacion || null;
    },

    async aceptarInvitacion(codigo, email, clave) {
      await sb.auth.signOut({ scope: 'local' });
      let { data, error } = await sb.auth.signUp({ email, password: clave });
      // Si un intento anterior creó la cuenta pero se cortó antes de unirla, entra con ella.
      if (error?.code === 'user_already_exists') {
        ({ data, error } = await sb.auth.signInWithPassword({ email, password: clave }));
        if (error) throw new Error('Ese email ya tiene una cuenta con otra contraseña. Pedile a Luciana un enlace nuevo.');
      }
      if (error?.code === 'weak_password') throw new Error('Esa contraseña es muy fácil. Probá con una más larga.');
      if (error) throw error;
      if (!data.session) {
        throw new Error('Falta un ajuste en la plataforma: en Supabase, apagá "Confirm email" (Authentication > Sign In / Providers > Email).');
      }
      await pedir(sb.rpc('aceptar_invitacion', { codigo }));
    },

    async cargar() {
      const [cursos, modulos, lecciones, personas, accesos, progreso] = await Promise.all([
        todas('cursos', 'creado_en', 'id'),
        todas('modulos', 'orden', 'id'),
        todas('lecciones', 'orden', 'id'),
        todas('personas', 'nombre', 'id'),
        todas('accesos', 'persona_id', 'curso_id'),
        todas('progreso', 'persona_id', 'leccion_id'),
      ]);
      return { cursos, modulos, lecciones, personas, accesos, progreso };
    },

    async crear(tabla, fila) {
      return pedir(sb.from(tabla).insert(fila).select().single());
    },

    async cambiar(tabla, id, cambios) {
      return pedir(sb.from(tabla).update(cambios).eq('id', id).select().single());
    },

    async borrar(tabla, id) {
      await pedir(sb.from(tabla).delete().eq('id', id));
    },

    async darAcceso(personaId, cursoId, si) {
      const fila = { persona_id: personaId, curso_id: cursoId };
      await pedir(si
        ? sb.from('accesos').upsert(fila, { ignoreDuplicates: true })
        : sb.from('accesos').delete().match(fila));
    },

    async marcar(personaId, leccionId, si) {
      const fila = { persona_id: personaId, leccion_id: leccionId };
      await pedir(si
        ? sb.from('progreso').upsert(fila, { ignoreDuplicates: true })
        : sb.from('progreso').delete().match(fila));
    },

    async invitar(personaId) {
      return pedir(sb.rpc('crear_invitacion', { persona: personaId }));
    },
  };
}
