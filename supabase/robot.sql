-- Mis Finanzas: robot de precios.
-- Ejecutar una vez en Supabase → SQL Editor (después de schema.sql).
-- El robot no usa contraseñas ni la llave maestra: usa una llave propia que solo sirve para
-- leer los productos y guardar precios (colección "offers"). En la base solo se guarda su huella (SHA-256).

-- 1) Nueva colección "offers": precios que encuentra el robot (una fila por producto y tienda).
alter table public.items drop constraint if exists items_collection_check;
alter table public.items add constraint items_collection_check
  check (collection in ('cards', 'installments', 'products', 'services', 'goals', 'kv', 'offers'));

-- 2) Llaves del robot (nadie puede leer esta tabla desde la app).
create table if not exists public.robot_tokens (
  token_hash text primary key,
  label      text,
  created_at timestamptz not null default now()
);
alter table public.robot_tokens enable row level security;
revoke all on public.robot_tokens from anon, authenticated;

create or replace function public.robot_ok(p_token text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.robot_tokens
                 where token_hash = encode(pg_catalog.sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex'));
$$;

-- 3) Lo único que el robot puede hacer: leer productos + precios guardados, y guardar precios.
create or replace function public.robot_state(p_token text)
returns table (user_id uuid, collection text, id text, data jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.robot_ok(p_token) then raise exception 'llave del robot inválida' using errcode = '42501'; end if;
  return query
    select i.user_id, i.collection, i.id, i.data from public.items i
    where i.collection in ('products', 'offers') and not i.deleted;
end $$;

create or replace function public.robot_put(p_token text, p_rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not public.robot_ok(p_token) then raise exception 'llave del robot inválida' using errcode = '42501'; end if;
  insert into public.items (user_id, collection, id, data, deleted)
  select (r->>'user_id')::uuid, 'offers', r->>'id',
         case when coalesce((r->>'deleted')::boolean, false) then null else r->'data' end,
         coalesce((r->>'deleted')::boolean, false)
  from jsonb_array_elements(p_rows) r
  where exists (select 1 from auth.users u where u.id = (r->>'user_id')::uuid)
  on conflict (user_id, collection, id) do update set data = excluded.data, deleted = excluded.deleted;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.robot_ok(text) from public, anon, authenticated;
revoke all on function public.robot_state(text) from public, authenticated;
revoke all on function public.robot_put(text, jsonb) from public, authenticated;
grant execute on function public.robot_state(text) to anon;
grant execute on function public.robot_put(text, jsonb) to anon;

-- 4) Registrar la llave del robot (solo su huella). Para cambiarla: borra la fila y agrega la nueva.
insert into public.robot_tokens (token_hash, label)
values ('8447bea773dd6e9de45e1a41d3fb1fcb6c96cb09604f1d8e58c86ee72e240dd6', 'robot de precios')
on conflict do nothing;
