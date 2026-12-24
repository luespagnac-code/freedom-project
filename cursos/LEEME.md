# Plataforma de cursos · Freedom Project

Página estática (sin compilación) con los datos en Supabase. Con `config.js` vacío abre en modo demo.

## Activarla

1. Crear un proyecto en Supabase.
2. En Authentication > Sign In / Providers > Email, apagar **Confirm email**. El acceso no depende del email: depende del enlace de invitación.
3. En Authentication > Users > Add user, crear el usuario de administración. Tiene que ser el primero.
4. En SQL Editor, correr `base-de-datos.sql`.
5. Completar `config.js` con la URL y la clave *publishable* del proyecto.
6. Publicar la carpeta.

## Archivos

- `app.js`: pantallas y acciones.
- `datos-supabase.js` / `datos-demo.js`: los mismos métodos, con datos reales o de ejemplo.
- `base-de-datos.sql`: tablas, permisos (RLS) e invitaciones.

Los videos no se guardan acá: cada clase guarda el enlace de YouTube, Vimeo, Bunny, Google Drive o Loom.
