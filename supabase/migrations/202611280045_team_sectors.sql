-- Equipe (pacote P7 de 28/11/2026): usuário pausado, setor com vários condomínios e a leitura
-- da tela de Setores. Só acrescenta: uma coluna, uma tabela e quatro funções novas.
-- Não muda nem apaga dado, não redefine função de outra migração e pode ser reaplicada.
-- * Pausa (R11): book_profiles.paused_at. O servidor recusa a sessão de quem está pausado;
--   a conta do Supabase não é apagada.
-- * Setor com vários condomínios (R10): book_sector_hotels. Sem linha = "Todos". A governança
--   continua com o condomínio único de book_sectors.hotel (migração 30).
-- * Quem organiza: o mestre e os administradores, como em book_sector_save (030), sempre por
--   função e com registro em book_sector_audit. Pausar é só do mestre, com book_user_audit.
begin;
do $$ begin
 if to_regprocedure('public.book_sector_member(uuid,uuid,boolean)') is null
  or to_regprocedure('public.book_hotel_folder(text)') is null then
  raise exception 'Aplique as migrações 30 a 43 primeiro.';
 end if;
end $$;

alter table public.book_profiles add column if not exists paused_at timestamptz;

create table if not exists public.book_sector_hotels(
 sector_id uuid not null references public.book_sectors(id),
 hotel text not null references public.book_condominiums(name),
 added_by uuid references public.book_profiles(id),
 added_at timestamptz not null default now(),
 primary key(sector_id,hotel)
);
create index if not exists book_sector_hotels_hotel on public.book_sector_hotels(hotel);
alter table public.book_sector_hotels enable row level security;
revoke all on public.book_sector_hotels from public,anon,authenticated;
grant select on public.book_sector_hotels to authenticated;
-- Mesma leitura de book_sectors (030): administradores e os membros do próprio setor.
drop policy if exists book_sector_hotels_read on public.book_sector_hotels;
create policy book_sector_hotels_read on public.book_sector_hotels for select to authenticated using(
 public.book_is_admin() or exists(select 1 from public.book_sector_members m where m.sector_id=book_sector_hotels.sector_id and m.user_id=auth.uid())
);

-- Pausar ou reativar uma conta. Só o mestre; o mestre não se pausa.
create or replace function public.book_user_pause(target_id uuid,expected_version bigint,pause boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare previous public.book_profiles; saved public.book_profiles;
begin
 if not public.book_is_master() then raise sqlstate '42501' using message='Somente o mestre pausa ou reativa contas.'; end if;
 if target_id is null or expected_version is null or expected_version<1 or pause is null then raise sqlstate '22023' using message='Conta inválida.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('book-user:'||target_id::text,0));
 select * into previous from public.book_profiles where id=target_id for update;
 if previous.id is null then raise sqlstate '22023' using message='Usuário inexistente.'; end if;
 if previous.mestre or previous.id=auth.uid() then raise sqlstate '42501' using message='O administrador mestre está protegido.'; end if;
 if previous.version<>expected_version then raise sqlstate 'PT409' using message='Usuário alterado por outra pessoa. Atualize a lista.'; end if;
 if (previous.paused_at is not null)=pause then
  return jsonb_build_object('id',previous.id,'version',previous.version,'paused_at',previous.paused_at,'changed',false);
 end if;
 update public.book_profiles p set paused_at=case when pause then now() end,version=p.version+1 where p.id=previous.id returning * into saved;
 insert into public.book_user_audit(actor_id,user_id,old_data,new_data)
  values(auth.uid(),saved.id,jsonb_build_object('paused_at',previous.paused_at),jsonb_build_object('paused_at',saved.paused_at));
 return jsonb_build_object('id',saved.id,'version',saved.version,'paused_at',saved.paused_at,'changed',true);
end $$;

-- Tela de Setores: setores ativos com condomínios e contas, as pessoas que podem entrar e os
-- condomínios que quem lê pode escolher. Só administradores; um administrador que não é mestre
-- vê os condomínios das contas apenas onde ele próprio tem acesso.
create or replace function public.book_sectors_overview()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor public.book_profiles;
begin
 select * into actor from public.book_profiles where id=auth.uid();
 if actor.id is null or actor.funcao<>'adm' then raise sqlstate '42501' using message='Somente o mestre e os administradores organizam setores.'; end if;
 return jsonb_build_object(
  'sectors',coalesce((select jsonb_agg(jsonb_build_object(
    'id',s.id,'name',s.name,'kind',s.kind,'hotel',s.hotel,'version',s.version,
    'hotels',coalesce((select jsonb_agg(h.hotel order by h.hotel) from public.book_sector_hotels h where h.sector_id=s.id),'[]'::jsonb),
    'members',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'nome',p.nome,'funcao',p.funcao,'mestre',p.mestre,'paused',p.paused_at is not null) order by p.nome)
      from public.book_sector_members m join public.book_profiles p on p.id=m.user_id where m.sector_id=s.id),'[]'::jsonb))
   order by array_position(array['administrativo','supervisao','manutencao','outro','governanca','central_reservas'],s.kind),lower(s.name))
   from public.book_sectors s where s.archived_at is null),'[]'::jsonb),
  'people',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'nome',p.nome,'funcao',p.funcao,'mestre',p.mestre,'paused',p.paused_at is not null,
    'hotels',coalesce((select jsonb_agg(a.hotel order by a.hotel) from public.book_hotel_access a where a.user_id=p.id and public.book_can_hotel(a.hotel)),'[]'::jsonb)) order by p.nome)
   from public.book_profiles p
   where p.funcao='adm' or actor.mestre or exists(select 1 from public.book_hotel_access a where a.user_id=p.id and public.book_can_hotel(a.hotel))),'[]'::jsonb),
  'condominiums',coalesce((select jsonb_agg(c.name order by c.name) from public.book_condominiums c where public.book_can_hotel(c.name)),'[]'::jsonb)
 );
end $$;

-- Criar ou renomear um setor e trocar os condomínios numa transação só. Usa book_sector_save (030)
-- para nome, tipo e versão; os condomínios vão para book_sector_hotels. Lista vazia = "Todos".
-- Quem não é mestre só põe ou tira condomínios a que tem acesso.
create or replace function public.book_sector_edit(target_sector uuid,expected_version bigint,sector_name text,sector_kind text default null,hotels text[] default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare saved jsonb; s public.book_sectors; old_hotels text[]; new_hotels text[];
begin
 if not public.book_is_admin() then raise sqlstate '42501' using message='Somente o mestre e os administradores organizam setores.'; end if;
 if hotels is not null and (cardinality(hotels)>500 or exists(select 1 from unnest(hotels) h where h is null or not public.book_hotel_exists(h))) then
  raise sqlstate '22023' using message='Condomínios inválidos.';
 end if;
 select coalesce(array_agg(distinct h order by h),'{}') into new_hotels from unnest(coalesce(hotels,'{}'::text[])) h;
 if target_sector is null then
  if sector_kind='governanca' then
   if cardinality(new_hotels)<>1 then raise sqlstate '22023' using message='A governança é de um condomínio só.'; end if;
   return public.book_sector_save(null,0,sector_name,'governanca',new_hotels[1],false)||jsonb_build_object('hotels','[]'::jsonb);
  end if;
  saved:=public.book_sector_save(null,0,sector_name,sector_kind,null,false);
 else
  select * into s from public.book_sectors where id=target_sector;
  if s.id is null or s.archived_at is not null then raise sqlstate '22023' using message='Setor indisponível.'; end if;
  if s.kind='governanca' and hotels is not null and new_hotels<>array[s.hotel] then raise sqlstate '22023' using message='O condomínio da governança não muda.'; end if;
  saved:=public.book_sector_save(target_sector,expected_version,sector_name,null,null,false);
 end if;
 s:=jsonb_populate_record(null::public.book_sectors,saved);
 if s.kind<>'governanca' and hotels is not null then
  select coalesce(array_agg(h.hotel order by h.hotel),'{}') into old_hotels from public.book_sector_hotels h where h.sector_id=s.id;
  if old_hotels<>new_hotels then
   if exists(select 1 from ((select unnest(old_hotels) except select unnest(new_hotels)) union (select unnest(new_hotels) except select unnest(old_hotels))) d(hotel)
     where not public.book_can_hotel(d.hotel)) then
    raise sqlstate '42501' using message='Sem acesso a este condomínio.';
   end if;
   delete from public.book_sector_hotels h where h.sector_id=s.id and h.hotel<>all(new_hotels);
   insert into public.book_sector_hotels(sector_id,hotel,added_by) select s.id,n.hotel,auth.uid() from unnest(new_hotels) n(hotel) on conflict do nothing;
   insert into public.book_sector_audit(actor_id,sector_id,action,previous,current)
    values(auth.uid(),s.id,'condomínios alterados',jsonb_build_object('hotels',to_jsonb(old_hotels)),jsonb_build_object('hotels',to_jsonb(new_hotels)));
  end if;
 end if;
 return saved||jsonb_build_object('hotels',coalesce((select jsonb_agg(h.hotel order by h.hotel) from public.book_sector_hotels h where h.sector_id=s.id),'[]'::jsonb));
end $$;

revoke all on function public.book_user_pause(uuid,bigint,boolean),public.book_sectors_overview(),public.book_sector_edit(uuid,bigint,text,text,text[]) from public,anon;
grant execute on function public.book_user_pause(uuid,bigint,boolean),public.book_sectors_overview(),public.book_sector_edit(uuid,bigint,text,text,text[]) to authenticated;
-- Regra da 043: anon não usa as sequências do schema public (esta migração não cria nenhuma).
revoke all on all sequences in schema public from anon;
notify pgrst,'reload schema';
commit;
