-- Patrimonio personal · esquema inicial
-- Un solo documento por usuario, CIFRADO en la aplicación (AES-256-GCM) antes de llegar a la base:
-- ni siquiera quien administre la base puede leer los saldos sin la clave que vive solo en Vercel.
-- RLS: solo el administrador (correo verificado) con segundo factor (aal2) lee o escribe su propia fila.

create table if not exists public.portfolio_state (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  version    bigint not null default 1,
  payload    text   not null check (length(payload) < 4000000),
  kind       text   not null default 'user' check (kind in ('user', 'market')),
  updated_at timestamptz not null default now()
);

create table if not exists public.portfolio_backups (
  id         bigserial primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  version    bigint not null,
  payload    text   not null,
  created_at timestamptz not null default now()
);
create index if not exists portfolio_backups_user_idx on public.portfolio_backups (user_id, id desc);

alter table public.portfolio_state   enable row level security;
alter table public.portfolio_state   force  row level security;
alter table public.portfolio_backups enable row level security;
alter table public.portfolio_backups force  row level security;

revoke all on public.portfolio_state, public.portfolio_backups from public, anon, authenticated;
revoke all on sequence public.portfolio_backups_id_seq from public, anon, authenticated;
grant select, insert, update on public.portfolio_state to authenticated;
grant select on public.portfolio_backups to authenticated;

-- Sin política de DELETE: nadie borra datos desde la API.
drop policy if exists state_select on public.portfolio_state;
drop policy if exists state_insert on public.portfolio_state;
drop policy if exists state_update on public.portfolio_state;
drop policy if exists backups_select on public.portfolio_backups;

create policy state_select on public.portfolio_state for select to authenticated
  using (user_id = (select auth.uid()) and (select auth.jwt() ->> 'email') = '__ADMIN_EMAIL__' and (select auth.jwt() ->> 'aal') = 'aal2');
create policy state_insert on public.portfolio_state for insert to authenticated
  with check (user_id = (select auth.uid()) and (select auth.jwt() ->> 'email') = '__ADMIN_EMAIL__' and (select auth.jwt() ->> 'aal') = 'aal2');
create policy state_update on public.portfolio_state for update to authenticated
  using (user_id = (select auth.uid()) and (select auth.jwt() ->> 'email') = '__ADMIN_EMAIL__' and (select auth.jwt() ->> 'aal') = 'aal2')
  with check (user_id = (select auth.uid()) and (select auth.jwt() ->> 'email') = '__ADMIN_EMAIL__' and (select auth.jwt() ->> 'aal') = 'aal2');
create policy backups_select on public.portfolio_backups for select to authenticated
  using (user_id = (select auth.uid()) and (select auth.jwt() ->> 'email') = '__ADMIN_EMAIL__' and (select auth.jwt() ->> 'aal') = 'aal2');

-- Copia automática de la versión anterior antes de cada cambio del usuario (y una al día en cambios de mercado).
create or replace function public.portfolio_state_before_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'user'
     or not exists (select 1 from public.portfolio_backups b where b.user_id = old.user_id and b.created_at > now() - interval '1 day') then
    insert into public.portfolio_backups (user_id, version, payload) values (old.user_id, old.version, old.payload);
    delete from public.portfolio_backups
      where user_id = old.user_id
        and id not in (select id from public.portfolio_backups where user_id = old.user_id order by id desc limit 300);
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.portfolio_state_before_update() from public, anon, authenticated;

drop trigger if exists portfolio_state_backup on public.portfolio_state;
create trigger portfolio_state_backup before update on public.portfolio_state
  for each row execute function public.portfolio_state_before_update();
