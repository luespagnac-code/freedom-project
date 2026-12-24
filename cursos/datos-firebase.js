// Acceso a los datos reales, en Firebase. Los permisos se aplican en firestore.rules.
//
// Para gastar pocas lecturas del plan gratis, cada curso es un solo documento (con sus
// módulos y clases adentro) y cada persona también (con sus cursos y clases completadas).
// cargar() los separa en las tablas que usa app.js.
function crearDatosFirebase(config) {
  firebase.initializeApp(config.firebase);
  const auth = firebase.auth();
  const base = firebase.firestore();
  const { serverTimestamp, arrayUnion, arrayRemove, delete: borrarCampo } = firebase.firestore.FieldValue;
  const doc = (coleccion, id) => base.collection(coleccion).doc(id);
  const nuevoId = () => base.collection('cursos').doc().id;
  const aFecha = (marca) => marca?.toDate().toISOString() ?? null;

  auth.languageCode = 'es';
  // Firebase recupera la sesión guardada en el navegador antes del primer aviso.
  const sesionLeida = new Promise((listo) => { auth.onAuthStateChanged(listo); });
  let cursoDe = {}; // en qué curso está cada módulo y cada clase

  function separar(cursos, personas) {
    const tablas = { cursos: [], modulos: [], lecciones: [], personas: [], accesos: [], progreso: [] };
    cursoDe = {};
    for (const { modulos, ...curso } of cursos) {
      tablas.cursos.push(curso);
      for (const { lecciones, ...modulo } of modulos) {
        cursoDe[modulo.id] = curso.id;
        tablas.modulos.push({ ...modulo, curso_id: curso.id });
        for (const leccion of lecciones) {
          cursoDe[leccion.id] = curso.id;
          tablas.lecciones.push({ ...leccion, modulo_id: modulo.id });
        }
      }
    }
    for (const { cursos: suyos, hechas, ...persona } of personas) {
      tablas.personas.push({ ...persona, ultimo_ingreso: aFecha(persona.ultimo_ingreso) });
      for (const curso_id of suyos) tablas.accesos.push({ persona_id: persona.id, curso_id });
      for (const [leccion_id, marca] of Object.entries(hechas)) {
        tablas.progreso.push({ persona_id: persona.id, leccion_id, completada_en: aFecha(marca) });
      }
    }
    return tablas;
  }

  const conId = (foto) => ({ ...foto.data({ serverTimestamps: 'estimate' }), id: foto.id });

  // Lee y guarda en una transacción, para no pisar cambios hechos en otra pestaña.
  function editarModulos(cursoId, editar) {
    return base.runTransaction(async (transaccion) => {
      const { modulos } = (await transaccion.get(doc('cursos', cursoId))).data();
      transaccion.update(doc('cursos', cursoId), { modulos: editar(modulos) });
    });
  }

  // Aplica un cambio a la lista donde está el módulo o la clase con ese id.
  function editarLista(tabla, id, editar) {
    return editarModulos(cursoDe[id], (modulos) => {
      if (tabla === 'modulos') return editar(modulos);
      const modulo = modulos.find((m) => m.lecciones.some((l) => l.id === id));
      modulo.lecciones = editar(modulo.lecciones);
      return modulos;
    });
  }

  async function miPersona() {
    const cuenta = await doc('cuentas', auth.currentUser.uid).get();
    if (!cuenta.exists) return null;
    try {
      return conId(await doc('personas', cuenta.data().persona_id).get());
    } catch (error) {
      if (error.code === 'permission-denied') return null; // la quitaron de la plataforma
      throw error;
    }
  }

  return {
    demo: false,

    async sesion() {
      await sesionLeida;
      if (!auth.currentUser) return null;
      if (auth.currentUser.uid === config.adminUid) return { rol: 'admin', email: auth.currentUser.email };
      const persona = await miPersona();
      if (!persona) return { rol: 'sin-acceso' };
      await doc('personas', persona.id).update({ ultimo_ingreso: serverTimestamp() });
      return { rol: 'persona', id: persona.id, nombre: persona.nombre };
    },

    async entrar(email, clave) {
      await auth.signInWithEmailAndPassword(email, clave);
    },

    async recuperar(email) {
      await auth.sendPasswordResetEmail(email);
    },

    async salir() {
      await auth.signOut();
    },

    async verInvitacion(codigo) {
      try {
        const invitacion = await doc('invitaciones', codigo).get();
        return invitacion.exists ? invitacion.data() : null;
      } catch (error) {
        if (error.code === 'permission-denied') return null; // venció
        throw error;
      }
    },

    async aceptarInvitacion(codigo, email, clave) {
      try {
        await auth.createUserWithEmailAndPassword(email, clave);
      } catch (error) {
        // Ya tenía cuenta, o un intento anterior se cortó antes de unirla: entra con ella.
        if (error.code !== 'auth/email-already-in-use') throw error;
        try {
          await auth.signInWithEmailAndPassword(email, clave);
        } catch (otro) {
          if (!['auth/invalid-credential', 'auth/wrong-password'].includes(otro.code)) throw otro;
          throw new Error('Ese email ya tiene una contraseña y no es esta. Escribí la que ya usabas, o tocá "Olvidé mi contraseña" y después volvé a este enlace.');
        }
      }
      const { persona_id } = (await doc('invitaciones', codigo).get()).data();
      const { uid } = auth.currentUser;
      const tanda = base.batch();
      tanda.set(doc('cuentas', uid), { persona_id, codigo });
      tanda.update(doc('personas', persona_id), { user_id: uid, invitacion: null, ultimo_ingreso: serverTimestamp() });
      tanda.delete(doc('invitaciones', codigo));
      await tanda.commit();
    },

    async cargar() {
      if (auth.currentUser.uid === config.adminUid) {
        const [cursos, personas] = await Promise.all([
          base.collection('cursos').orderBy('creado_en').get(),
          base.collection('personas').orderBy('nombre').get(),
        ]);
        return separar(cursos.docs.map(conId), personas.docs.map(conId));
      }
      const persona = await miPersona();
      if (!persona) throw new Error('Tu acceso cambió. Volvé a cargar la página.');
      const cursos = await Promise.all(persona.cursos.map((id) => doc('cursos', id).get().then(conId, (error) => {
        if (error.code === 'permission-denied') return null; // está en borrador o se borró
        throw error;
      })));
      return separar(cursos.filter(Boolean), [persona]);
    },

    async crear(tabla, fila) {
      if (tabla === 'cursos') {
        const nuevo = await base.collection('cursos').add({ ...fila, modulos: [], creado_en: serverTimestamp() });
        return { ...fila, id: nuevo.id };
      }
      if (tabla === 'personas') {
        const nueva = await base.collection('personas').add({ ...fila, cursos: [], hechas: {}, user_id: null, invitacion: null, ultimo_ingreso: null });
        return { ...fila, id: nueva.id };
      }
      const id = nuevoId();
      if (tabla === 'modulos') {
        const { curso_id, ...modulo } = fila;
        await editarModulos(curso_id, (modulos) => [...modulos, { ...modulo, id, lecciones: [] }]);
      } else {
        const { modulo_id, ...leccion } = fila;
        await editarModulos(cursoDe[modulo_id], (modulos) => {
          modulos.find((m) => m.id === modulo_id).lecciones.push({ ...leccion, id });
          return modulos;
        });
      }
      return { ...fila, id };
    },

    async cambiar(tabla, id, cambios) {
      if (tabla === 'cursos') await doc('cursos', id).update(cambios);
      else await editarLista(tabla, id, (lista) => lista.map((f) => (f.id === id ? { ...f, ...cambios } : f)));
    },

    async ordenar(tabla, ids) {
      await editarLista(tabla, ids[0], (lista) => lista.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)));
    },

    async borrar(tabla, id) {
      if (tabla === 'cursos') return doc('cursos', id).delete();
      if (tabla !== 'personas') return editarLista(tabla, id, (lista) => lista.filter((f) => f.id !== id));
      const { user_id, invitacion } = (await doc('personas', id).get()).data();
      const tanda = base.batch();
      tanda.delete(doc('personas', id));
      if (user_id) tanda.delete(doc('cuentas', user_id));
      if (invitacion) tanda.delete(doc('invitaciones', invitacion));
      return tanda.commit();
    },

    async darAcceso(personaId, cursoId, si) {
      await doc('personas', personaId).update({ cursos: si ? arrayUnion(cursoId) : arrayRemove(cursoId) });
    },

    async marcar(personaId, leccionId, si) {
      await doc('personas', personaId).update({
        [`hechas.${leccionId}`]: si ? serverTimestamp() : borrarCampo(),
        ultimo_ingreso: serverTimestamp(),
      });
    },

    async invitar(persona) {
      const codigo = nuevoId() + nuevoId();
      const vence = firebase.firestore.Timestamp.fromMillis(Date.now() + 30 * 864e5);
      const actual = (await doc('personas', persona.id).get()).data();
      const tanda = base.batch();
      if (actual.invitacion) tanda.delete(doc('invitaciones', actual.invitacion));
      tanda.set(doc('invitaciones', codigo), { persona_id: persona.id, nombre: persona.nombre, email: persona.email, vence });
      tanda.update(doc('personas', persona.id), { invitacion: codigo });
      await tanda.commit();
      return codigo;
    },
  };
}
