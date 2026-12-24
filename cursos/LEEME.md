# Plataforma de cursos · Freedom Project

Página estática (sin compilación) con los datos en Firebase, dentro del plan gratis Spark. Con `config.js` vacío abre en modo demo.

## Activarla

1. Crear un proyecto en https://console.firebase.google.com (plan Spark, sin medio de pago).
2. Security > Authentication > Sign-in method: habilitar **Email/password**.
3. Authentication > Users > Add user: crear el usuario de administración y copiar su **User UID**.
4. Databases & Storage > Firestore > Create database, en modo producción.
5. Pestaña Rules: pegar `firestore.rules` con el UID en lugar de `PEGAR_UID_ADMIN`, y publicar.
6. Configuración del proyecto > Tus apps > Web: registrar la app y copiar sus datos en `config.js`, junto con el mismo UID en `adminUid`.
7. Publicar la carpeta.

## Archivos

- `app.js`: pantallas y acciones.
- `datos-firebase.js` / `datos-demo.js`: los mismos métodos, con datos reales o de ejemplo.
- `firestore.rules`: quién puede leer y cambiar cada cosa.
- `vendor/`: SDK de Firebase 13.4.0 (archivos `compat` del paquete npm `firebase`).

Los videos no se guardan acá: cada clase guarda el enlace de YouTube, Vimeo, Bunny, Google Drive o Loom.

Quitar a una persona borra su ficha, su progreso y su acceso. Su cuenta de email queda en Authentication sin permisos; se puede borrar desde la consola.
