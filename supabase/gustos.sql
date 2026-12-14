-- Mis Finanzas v1.7: permite guardar la colección "gustos" (gastos no planeados).
-- Ejecutar una vez en Supabase → SQL Editor.
alter table public.items drop constraint if exists items_collection_check;
alter table public.items add constraint items_collection_check
  check (collection in ('cards', 'installments', 'products', 'services', 'goals', 'gustos', 'kv', 'offers'));
