-- Respaldos escalonados: además de las últimas 300 versiones se conserva la última versión de CADA DÍA durante 400 días.
-- Así, aunque alguien con una sesión robada hiciera cientos de cambios seguidos, las copias buenas de días anteriores no se pierden.
create or replace function public.portfolio_state_before_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'user'
     or not exists (select 1 from public.portfolio_backups b where b.user_id = old.user_id and b.created_at > now() - interval '1 day') then
    insert into public.portfolio_backups (user_id, version, payload) values (old.user_id, old.version, old.payload);
    delete from public.portfolio_backups b
      where b.user_id = old.user_id
        and b.id not in (select id from public.portfolio_backups where user_id = old.user_id order by id desc limit 300)
        and b.id not in (
          select distinct on (date_trunc('day', c.created_at)) c.id
            from public.portfolio_backups c
           where c.user_id = old.user_id and c.created_at > now() - interval '400 days'
           order by date_trunc('day', c.created_at), c.id desc);
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.portfolio_state_before_update() from public, anon, authenticated;
