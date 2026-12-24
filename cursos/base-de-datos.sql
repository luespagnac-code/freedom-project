-- Plataforma de cursos · Freedom Project - Luciana Espagnac
--
-- Antes de correr esto en Supabase (SQL Editor), creá tu propio usuario en
-- Authentication > Users > Add user. El primer usuario queda como administrador.
-- Se puede volver a correr sin perder datos.

do $$
begin
  if not exists (select 1 from auth.users) then
    raise exception 'Primero creá tu usuario en Authentication > Users > Add user, y después volvé a correr este archivo.';
  end if;
end $$;

-- Tablas ---------------------------------------------------------------

create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create table if not exists public.cursos (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  descripcion text not null default '',
  publicado boolean not null default false,
  creado_en timestamptz not null default now()
);

create table if not exists public.modulos (
  id uuid primary key default gen_random_uuid(),
  curso_id uuid not null references public.cursos (id) on delete cascade,
  titulo text not null,
  orden int not null default 0
);
create index if not exists modulos_curso on public.modulos (curso_id);

create table if not exists public.lecciones (
  id uuid primary key default gen_random_uuid(),
  modulo_id uuid not null references public.modulos (id) on delete cascade,
  titulo text not null,
  descripcion text not null default '',
  video_url text not null default '',
  material_url text not null default '',
  minutos int,
  orden int not null default 0
);
create index if not exists lecciones_modulo on public.lecciones (modulo_id);

-- Una persona existe desde que se la invita. user_id se completa cuando crea
-- su contraseña, así su progreso no se pierde si hay que invitarla de nuevo.
create table if not exists public.personas (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  email text not null unique check (email = lower(trim(email))),
  user_id uuid unique references auth.users (id) on delete set null,
  invitacion text unique,
  invitacion_vence timestamptz,
  ultimo_ingreso timestamptz,
  creada_en timestamptz not null default now()
);

create table if not exists public.accesos (
  persona_id uuid not null references public.personas (id) on delete cascade,
  curso_id uuid not null references public.cursos (id) on delete cascade,
  desde timestamptz not null default now(),
  primary key (persona_id, curso_id)
);
create index if not exists accesos_curso on public.accesos (curso_id);

create table if not exists public.progreso (
  persona_id uuid not null references public.personas (id) on delete cascade,
  leccion_id uuid not null references public.lecciones (id) on delete cascade,
  completada_en timestamptz not null default now(),
  primary key (persona_id, leccion_id)
);
create index if not exists progreso_leccion on public.progreso (leccion_id);

insert into public.admins (user_id)
select id from auth.users
where not exists (select 1 from public.admins)
order by created_at
limit 1;

-- Funciones de permisos ------------------------------------------------

create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

create or replace function public.mi_persona() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.personas where user_id = auth.uid();
$$;

create or replace function public.puedo_ver_curso(curso uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.accesos a
    join public.personas p on p.id = a.persona_id
    join public.cursos c on c.id = a.curso_id
    where a.curso_id = curso and p.user_id = auth.uid() and c.publicado
  );
$$;

create or replace function public.puedo_ver_leccion(leccion uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.lecciones l
    join public.modulos m on m.id = l.modulo_id
    where l.id = leccion and public.puedo_ver_curso(m.curso_id)
  );
$$;

-- Reglas de acceso -----------------------------------------------------

alter table public.admins enable row level security;
alter table public.cursos enable row level security;
alter table public.modulos enable row level security;
alter table public.lecciones enable row level security;
alter table public.personas enable row level security;
alter table public.accesos enable row level security;
alter table public.progreso enable row level security;

revoke all on public.admins, public.cursos, public.modulos, public.lecciones,
  public.personas, public.accesos, public.progreso from anon;
grant select, insert, update, delete on public.cursos, public.modulos,
  public.lecciones, public.personas, public.accesos, public.progreso to authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['cursos', 'modulos', 'lecciones', 'personas', 'accesos', 'progreso'] loop
    execute format('drop policy if exists admin_todo on public.%I', t);
    execute format(
      'create policy admin_todo on public.%I for all to authenticated
         using ((select public.es_admin())) with check ((select public.es_admin()))', t);
  end loop;
end $$;

drop policy if exists ver_mis_cursos on public.cursos;
create policy ver_mis_cursos on public.cursos for select to authenticated
  using (public.puedo_ver_curso(id));

drop policy if exists ver_mis_modulos on public.modulos;
create policy ver_mis_modulos on public.modulos for select to authenticated
  using (public.puedo_ver_curso(curso_id));

drop policy if exists ver_mis_lecciones on public.lecciones;
create policy ver_mis_lecciones on public.lecciones for select to authenticated
  using (public.puedo_ver_leccion(id));

drop policy if exists ver_mi_ficha on public.personas;
create policy ver_mi_ficha on public.personas for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists ver_mi_progreso on public.progreso;
create policy ver_mi_progreso on public.progreso for select to authenticated
  using (persona_id = (select public.mi_persona()));

drop policy if exists completar_leccion on public.progreso;
create policy completar_leccion on public.progreso for insert to authenticated
  with check (persona_id = (select public.mi_persona()) and public.puedo_ver_leccion(leccion_id));

drop policy if exists desmarcar_leccion on public.progreso;
create policy desmarcar_leccion on public.progreso for delete to authenticated
  using (persona_id = (select public.mi_persona()));

-- Invitaciones ---------------------------------------------------------

-- Genera un enlace nuevo, válido por 30 días. Si la persona ya tenía cuenta
-- (por ejemplo, olvidó la contraseña), la borra para que cree otra con el mismo
-- email. Su progreso queda intacto.
create or replace function public.crear_invitacion(persona uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  codigo text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  correo text;
begin
  if not public.es_admin() then
    raise exception 'Sin permiso';
  end if;
  select email into correo from public.personas where id = persona;
  if correo is null then
    raise exception 'Esa persona no existe';
  end if;
  if exists (select 1 from auth.users u join public.admins a on a.user_id = u.id
             where lower(u.email) = correo) then
    raise exception 'Ese email es el de administración. Usá otro para probar como alumna.';
  end if;
  delete from auth.users u
  where lower(u.email) = correo
     or u.id = (select p.user_id from public.personas p where p.id = persona);
  update public.personas
  set invitacion = codigo, invitacion_vence = now() + interval '30 days', user_id = null
  where id = persona;
  return codigo;
end $$;

-- Lo que ve quien abre el enlace antes de tener cuenta.
create or replace function public.ver_invitacion(codigo text)
returns table (nombre text, email text)
language sql stable security definer set search_path = '' as $$
  select p.nombre, p.email from public.personas p
  where p.invitacion = codigo and p.invitacion_vence > now();
$$;

-- Une la cuenta recién creada con la ficha invitada. Sin el código no hay acceso.
create or replace function public.aceptar_invitacion(codigo text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.personas p
  set user_id = auth.uid(), invitacion = null, invitacion_vence = null, ultimo_ingreso = now()
  where p.invitacion = codigo
    and p.invitacion_vence > now()
    and p.email = (select lower(u.email) from auth.users u where u.id = auth.uid());
  if not found then
    raise exception 'La invitación no es válida o ya venció';
  end if;
end $$;

create or replace function public.registrar_ingreso() returns void
language sql security definer set search_path = '' as $$
  update public.personas set ultimo_ingreso = now() where user_id = auth.uid();
$$;

-- Al borrar una persona también se borra su cuenta.
create or replace function public.borrar_cuenta_de_persona() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from auth.users u
  where u.id = old.user_id
    and not exists (select 1 from public.admins a where a.user_id = u.id);
  return old;
end $$;

drop trigger if exists borrar_cuenta on public.personas;
create trigger borrar_cuenta after delete on public.personas
  for each row execute function public.borrar_cuenta_de_persona();

revoke execute on function public.es_admin(), public.mi_persona(),
  public.puedo_ver_curso(uuid), public.puedo_ver_leccion(uuid),
  public.crear_invitacion(uuid), public.ver_invitacion(text),
  public.aceptar_invitacion(text), public.registrar_ingreso(),
  public.borrar_cuenta_de_persona() from public, anon;
grant execute on function public.es_admin(), public.mi_persona(),
  public.puedo_ver_curso(uuid), public.puedo_ver_leccion(uuid),
  public.crear_invitacion(uuid), public.aceptar_invitacion(text),
  public.registrar_ingreso() to authenticated;
grant execute on function public.ver_invitacion(text) to anon, authenticated;
