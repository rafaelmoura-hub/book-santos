-- Setores da equipe e seus membros (decisões 1B, 2B e 3B de 28/11/2026).
-- Somente o mestre e os administradores criam ou alteram, sempre por função; nada é apagado.
begin;
do $$ begin if to_regprocedure('public.book_release_status()') is null then raise exception 'Aplique a migração 29 primeiro.'; end if; end $$;
create table if not exists public.book_sectors(
 id uuid primary key default gen_random_uuid(),
 name text not null check(length(btrim(name)) between 2 and 80 and name=btrim(name)),
 kind text not null check(kind in ('administrativo','supervisao','manutencao','governanca','central_reservas','outro')),
 hotel text references public.book_condominiums(name),
 archived_at timestamptz,
 version bigint not null default 1,
 created_by uuid references public.book_profiles(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 -- Governança é sempre de um condomínio; os outros setores não são.
 check((kind='governanca')=(hotel is not null))
);
create unique index if not exists book_sectors_name on public.book_sectors(lower(name));
create unique index if not exists book_sectors_governance on public.book_sectors(hotel) where kind='governanca' and archived_at is null;
create table if not exists public.book_sector_members(
 sector_id uuid not null references public.book_sectors(id),
 user_id uuid not null references public.book_profiles(id) on delete cascade,
 added_by uuid references public.book_profiles(id),
 added_at timestamptz not null default now(),
 primary key(sector_id,user_id)
);
create index if not exists book_sector_members_user on public.book_sector_members(user_id);
create table if not exists public.book_sector_audit(
 id bigint generated always as identity primary key,
 actor_id uuid not null,sector_id uuid not null,action text not null,
 previous jsonb,current jsonb,created_at timestamptz not null default now()
);
alter table public.book_sectors enable row level security;
alter table public.book_sector_members enable row level security;
alter table public.book_sector_audit enable row level security;
revoke all on public.book_sectors,public.book_sector_members,public.book_sector_audit from public,anon,authenticated;
grant select on public.book_sectors,public.book_sector_members,public.book_sector_audit to authenticated;
drop policy if exists book_sectors_read on public.book_sectors;
create policy book_sectors_read on public.book_sectors for select to authenticated using(
 public.book_is_admin() or exists(select 1 from public.book_sector_members m where m.sector_id=book_sectors.id and m.user_id=auth.uid())
);
drop policy if exists book_sector_members_read on public.book_sector_members;
create policy book_sector_members_read on public.book_sector_members for select to authenticated using(public.book_is_admin() or user_id=auth.uid());
drop policy if exists book_sector_audit_read on public.book_sector_audit;
create policy book_sector_audit_read on public.book_sector_audit for select to authenticated using(public.book_is_master());

-- Setores fixos iniciais. A governança é criada por condomínio, pela tela, quando o login existir.
insert into public.book_sectors(name,kind) values
 ('Administrativo','administrativo'),('Supervisão','supervisao'),('Manutenção','manutencao'),('Central de reservas','central_reservas')
on conflict do nothing;

-- Usado pelas regras de chat e de finalização: membro de um setor ativo de um destes tipos.
create or replace function public.book_in_sector(kinds text[])
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.book_sector_members m join public.book_sectors s on s.id=m.sector_id
  where m.user_id=auth.uid() and s.archived_at is null and s.kind=any(kinds));
$$;

create or replace function public.book_sector_save(sector_id uuid,expected_version bigint,sector_name text,sector_kind text default null,site text default null,archive boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare previous public.book_sectors; saved public.book_sectors; clean_name text;
begin
 if not public.book_is_admin() then raise sqlstate '42501' using message='Somente o mestre e os administradores organizam setores.'; end if;
 clean_name:=regexp_replace(btrim(sector_name),'[[:space:]]+',' ','g');
 if expected_version is null or expected_version<0 or clean_name is null or length(clean_name) not between 2 and 80 or archive is null then raise sqlstate '22023' using message='Setor inválido.'; end if;
 perform pg_advisory_xact_lock(72491030);
 if sector_id is null then
  if expected_version<>0 or sector_kind is null or sector_kind not in ('administrativo','supervisao','manutencao','governanca','central_reservas','outro')
   or (sector_kind='governanca')<>(site is not null) then raise sqlstate '22023' using message='Setor inválido.'; end if;
  if site is not null and (not public.book_hotel_exists(site) or not public.book_can_hotel(site)) then raise sqlstate '42501' using message='Sem acesso a este condomínio.'; end if;
  if exists(select 1 from public.book_sectors s where lower(s.name)=lower(clean_name)) then raise sqlstate 'PT409' using message='Já existe um setor com este nome.'; end if;
  if site is not null and exists(select 1 from public.book_sectors s where s.kind='governanca' and s.hotel=site and s.archived_at is null) then raise sqlstate 'PT409' using message='Este condomínio já tem um setor de governança.'; end if;
  insert into public.book_sectors(name,kind,hotel,created_by,archived_at) values(clean_name,sector_kind,site,auth.uid(),case when archive then now() end) returning * into saved;
 else
  select * into previous from public.book_sectors s where s.id=sector_id for update;
  if previous.id is null then raise sqlstate '22023' using message='Setor inexistente.'; end if;
  if previous.version<>expected_version then raise sqlstate 'PT409' using message='Setor alterado por outra pessoa. Atualize a lista.'; end if;
  -- Tipo e condomínio ficam fixos: trocar a governança de condomínio exige criar outro setor.
  if (sector_kind is not null and sector_kind<>previous.kind) or (site is distinct from previous.hotel and site is not null) then raise sqlstate '22023' using message='Tipo e condomínio do setor não mudam.'; end if;
  if exists(select 1 from public.book_sectors s where lower(s.name)=lower(clean_name) and s.id<>previous.id) then raise sqlstate 'PT409' using message='Já existe um setor com este nome.'; end if;
  if not archive and previous.archived_at is not null and previous.kind='governanca' and exists(select 1 from public.book_sectors s where s.kind='governanca' and s.hotel=previous.hotel and s.archived_at is null and s.id<>previous.id) then raise sqlstate 'PT409' using message='Este condomínio já tem um setor de governança.'; end if;
  update public.book_sectors s set name=clean_name,archived_at=case when archive then coalesce(previous.archived_at,now()) end,version=s.version+1,updated_at=now() where s.id=previous.id returning * into saved;
 end if;
 insert into public.book_sector_audit(actor_id,sector_id,action,previous,current) values(auth.uid(),saved.id,case when previous.id is null then 'criado' else 'alterado' end,case when previous.id is null then null else to_jsonb(previous) end,to_jsonb(saved));
 return to_jsonb(saved);
end $$;

create or replace function public.book_sector_member(target_sector uuid,target_user uuid,is_member boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.book_sectors; p public.book_profiles; changed integer;
begin
 if not public.book_is_admin() then raise sqlstate '42501' using message='Somente o mestre e os administradores organizam setores.'; end if;
 if target_sector is null or target_user is null or is_member is null then raise sqlstate '22023' using message='Membro inválido.'; end if;
 perform pg_advisory_xact_lock(72491030);
 select * into s from public.book_sectors where id=target_sector for update;
 if s.id is null or s.archived_at is not null then raise sqlstate '22023' using message='Setor indisponível.'; end if;
 select * into p from public.book_profiles where id=target_user;
 if p.id is null then raise sqlstate '22023' using message='Usuário inexistente.'; end if;
 if is_member then
  -- Equipe interna tem conta administrativa; governança é o login único do condomínio.
  if s.kind in ('administrativo','supervisao','manutencao') and p.funcao<>'adm' then raise sqlstate '22023' using message='Este setor aceita somente contas da equipe.'; end if;
  if s.kind='governanca' then
   if p.funcao<>'cliente' or not exists(select 1 from public.book_hotel_access a where a.user_id=p.id and public.book_hotel_name(a.hotel)=public.book_hotel_name(s.hotel)) then raise sqlstate '22023' using message='A governança usa uma conta de cliente com acesso ao condomínio.'; end if;
   if not public.book_can_hotel(s.hotel) then raise sqlstate '42501' using message='Sem acesso a este condomínio.'; end if;
   if exists(select 1 from public.book_sector_members m where m.sector_id=s.id and m.user_id<>p.id) then raise sqlstate 'PT409' using message='A governança usa um único login por condomínio.'; end if;
   if exists(select 1 from public.book_sector_members m join public.book_sectors o on o.id=m.sector_id where m.user_id=p.id and o.kind='governanca' and o.archived_at is null and o.id<>s.id) then raise sqlstate 'PT409' using message='Este login já é a governança de outro condomínio.'; end if;
  end if;
  insert into public.book_sector_members(sector_id,user_id,added_by) values(s.id,p.id,auth.uid()) on conflict do nothing;
 else
  delete from public.book_sector_members where sector_id=s.id and user_id=p.id;
 end if;
 get diagnostics changed=row_count;
 if changed>0 then
  insert into public.book_sector_audit(actor_id,sector_id,action,previous,current) values(auth.uid(),s.id,case when is_member then 'membro incluído' else 'membro removido' end,null,jsonb_build_object('user_id',p.id,'nome',p.nome));
 end if;
 return jsonb_build_object('sector',s.id,'user',p.id,'member',is_member,'changed',changed>0);
end $$;
revoke all on function public.book_in_sector(text[]),public.book_sector_save(uuid,bigint,text,text,text,boolean),public.book_sector_member(uuid,uuid,boolean) from public,anon;
grant execute on function public.book_in_sector(text[]),public.book_sector_save(uuid,bigint,text,text,text,boolean),public.book_sector_member(uuid,uuid,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
