-- Mis Finanzas: estructura de la base de datos en Supabase.
-- Ejecutar una vez en Supabase → SQL Editor.

-- 1) Tabla única de registros: cada fila es un elemento de una colección
--    (cards, installments, products, services, goals, kv) de un usuario.
create table if not exists public.items (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  collection text        not null check (collection in ('cards', 'installments', 'products', 'services', 'goals', 'gustos', 'kv', 'offers')),
  id         text        not null,
  data       jsonb,
  deleted    boolean     not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, collection, id)
);
create index if not exists items_user_updated on public.items (user_id, updated_at);

-- La hora de modificación la pone el servidor (así todos los dispositivos usan el mismo reloj).
create or replace function public.items_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists items_touch on public.items;
create trigger items_touch before insert or update on public.items
for each row execute function public.items_touch();

-- 2) Seguridad: cada usuario solo puede ver y modificar sus propias filas.
alter table public.items enable row level security;
drop policy if exists "items_own" on public.items;
create policy "items_own" on public.items
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on public.items from anon;
grant select, insert, update, delete on public.items to authenticated;

-- 3) Fotos: bucket privado; cada usuario solo accede a su carpeta (<user_id>/...).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('images', 'images', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "images_own_select" on storage.objects;
drop policy if exists "images_own_insert" on storage.objects;
drop policy if exists "images_own_update" on storage.objects;
drop policy if exists "images_own_delete" on storage.objects;
create policy "images_own_select" on storage.objects for select to authenticated
  using (bucket_id = 'images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "images_own_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "images_own_update" on storage.objects for update to authenticated
  using (bucket_id = 'images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "images_own_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'images' and (storage.foldername(name))[1] = (select auth.uid())::text);
