-- Aprovação do proprietário (decisões 6A e 2A de 28/11/2026) e regras do card validadas no banco:
-- tipo de serviço da lista fechada, finalização só por assistentes e supervisão, e custo acima do
-- limite do proprietário só avança com "Aprovado pelo proprietário" e print anexado.
begin;
do $$ begin
 if to_regclass('public.book_service_types') is null or to_regprocedure('public.book_in_sector(text[])') is null then raise exception 'Aplique as migrações 30 a 32 primeiro.'; end if;
end $$;
create table if not exists public.book_owner_spending_limits(
 hotel text not null,apartment text not null,
 limit_mode text not null check(limit_mode in ('ate_50','ate_100','ate_150','sempre')),
 version bigint not null default 1,
 updated_by uuid not null references public.book_profiles(id),updated_at timestamptz not null default now(),
 primary key(hotel,apartment),foreign key(hotel,apartment) references public.book_apartments(hotel,apartment)
);
create table if not exists public.book_owner_approvals(
 record_id text primary key,
 hotel text not null,
 approved_amount numeric(14,2) not null check(approved_amount>0),
 attachment jsonb not null check(jsonb_typeof(attachment)='object'),
 approved_by uuid not null references public.book_profiles(id),
 approved_by_name text not null,
 approved_at timestamptz not null default now(),
 version bigint not null default 1
);
create table if not exists public.book_owner_approval_audit(
 id bigint generated always as identity primary key,
 kind text not null check(kind in ('limite','aprovacao')),
 hotel text not null,apartment text,record_id text,actor_id uuid not null,
 previous jsonb,current jsonb,created_at timestamptz not null default now()
);
alter table public.book_owner_spending_limits enable row level security;
alter table public.book_owner_approvals enable row level security;
alter table public.book_owner_approval_audit enable row level security;
revoke all on public.book_owner_spending_limits,public.book_owner_approvals,public.book_owner_approval_audit from public,anon,authenticated;
grant select on public.book_owner_spending_limits,public.book_owner_approvals,public.book_owner_approval_audit to authenticated;
drop policy if exists book_owner_limits_read on public.book_owner_spending_limits;
create policy book_owner_limits_read on public.book_owner_spending_limits for select to authenticated using(public.book_is_admin() and public.book_can_hotel(hotel));
drop policy if exists book_owner_approvals_read on public.book_owner_approvals;
create policy book_owner_approvals_read on public.book_owner_approvals for select to authenticated using(public.book_is_admin() and public.book_flow_can('ordensServico',record_id));
drop policy if exists book_owner_approval_audit_read on public.book_owner_approval_audit;
create policy book_owner_approval_audit_read on public.book_owner_approval_audit for select to authenticated using(public.book_is_master());

-- Limite sem aviso, em reais. "sempre" = qualquer custo acima de zero pede aprovação.
create or replace function public.book_owner_limit_value(mode text)
returns numeric language sql immutable set search_path='' as $$
 select case mode when 'ate_50' then 50.00 when 'ate_100' then 100.00 when 'ate_150' then 150.00 else 0.00 end;
$$;
-- Apartamento sem limite cadastrado devolve null e segue direto até alguém cadastrar o limite
-- (resposta 1B do Rafael, 28/11/2026).
create or replace function public.book_owner_limit_for(site text,unit text)
returns numeric language sql stable security definer set search_path='' as $$
 select (select public.book_owner_limit_value(l.limit_mode) from public.book_owner_spending_limits l
  where public.book_hotel_name(l.hotel)=public.book_hotel_name(site) and l.apartment=unit limit 1);
$$;
-- Custo do card: o maior entre o total gravado e a soma de serviço e material.
create or replace function public.book_owner_card_cost(doc jsonb)
returns numeric language sql immutable set search_path='' as $$
 select greatest(public.book_money(doc#>'{fechamento,custoTotal}',false),
  public.book_money(doc#>'{fechamento,valorServico}',false)+public.book_money(doc#>'{fechamento,valorMaterial}',false));
$$;

create or replace function public.book_owner_limit_set(site text,unit text,mode text,expected_version bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare previous public.book_owner_spending_limits; saved public.book_owner_spending_limits;
begin
 if not public.book_is_admin() or not public.book_can_tab('condominios') or not public.book_can_hotel(site) then raise sqlstate '42501' using message='Sem acesso a este apartamento.'; end if;
 if mode is null or mode not in ('ate_50','ate_100','ate_150','sempre') or expected_version is null or expected_version<0 then raise sqlstate '22023' using message='Limite inválido.'; end if;
 perform 1 from public.book_apartments a join public.book_condominiums c on c.name=a.hotel where a.hotel=site and a.apartment=unit and a.archived_at is null and c.archived_at is null;
 if not found then raise sqlstate '22023' using message='Apartamento indisponível.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('book-owner-limit:'||site||chr(31)||unit,0));
 select * into previous from public.book_owner_spending_limits where hotel=site and apartment=unit for update;
 if coalesce(previous.version,0)<>expected_version then raise sqlstate 'PT409' using message='Limite alterado por outra pessoa. Reabra antes de salvar.'; end if;
 insert into public.book_owner_spending_limits(hotel,apartment,limit_mode,updated_by) values(site,unit,mode,auth.uid())
 on conflict(hotel,apartment) do update set limit_mode=excluded.limit_mode,version=book_owner_spending_limits.version+1,updated_by=auth.uid(),updated_at=now() returning * into saved;
 insert into public.book_owner_approval_audit(kind,hotel,apartment,actor_id,previous,current) values('limite',site,unit,auth.uid(),case when previous.hotel is null then null else to_jsonb(previous) end,to_jsonb(saved));
 return to_jsonb(saved);
end $$;

-- "Aprovado pelo proprietário": quem marcou e quando vêm do banco, nunca da tela.
-- O print precisa já estar no Storage, enviado por quem marca, no condomínio do card.
create or replace function public.book_owner_approval_mark(target_id text,expected_version bigint,amount text,file_ref text,file_name text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.book_records; previous public.book_owner_approvals; saved public.book_owner_approvals; actor public.book_profiles; value numeric;
begin
 if not public.book_is_admin() or not public.book_can_tab('os') or not public.book_flow_can('ordensServico',target_id,true) then raise sqlstate '42501' using message='Sem acesso a este card.'; end if;
 if expected_version is null or expected_version<0 or amount is null or coalesce(length(btrim(file_name)),0) not between 1 and 200 then raise sqlstate '22023' using message='Informe valor aprovado e print da aprovação.'; end if;
 value:=public.book_money(to_jsonb(btrim(amount)),true);
 if value<=0 then raise sqlstate '22023' using message='Informe o valor aprovado pelo proprietário.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('ordensServico:'||target_id,0));
 select * into r from public.book_records where collection='ordensServico' and id=target_id for update;
 if r.id is null then raise sqlstate '22023' using message='Card inexistente.'; end if;
 if r.data->>'status'='Finalizada' then raise sqlstate '42501' using message='Card finalizado: reabra para alterar a aprovação.'; end if;
 if not public.book_catalog_file_valid(file_ref) or split_part(file_ref,'/',4)<>auth.uid()::text
  or public.book_hotel_name(split_part(file_ref,'/',5))<>public.book_hotel_name(r.hotel)
  or not exists(select 1 from storage.objects o where o.bucket_id='book-attachments' and o.name=substr(file_ref,12)) then
  raise sqlstate '22023' using message='Anexe o print da aprovação neste condomínio.'; end if;
 select * into previous from public.book_owner_approvals where record_id=target_id for update;
 if coalesce(previous.version,0)<>expected_version then raise sqlstate 'PT409' using message='Aprovação alterada por outra pessoa. Reabra o card.'; end if;
 select * into actor from public.book_profiles where id=auth.uid();
 insert into public.book_owner_approvals(record_id,hotel,approved_amount,attachment,approved_by,approved_by_name)
 values(target_id,r.hotel,round(value,2),jsonb_build_object('dados',file_ref,'nome',btrim(file_name)),actor.id,actor.nome)
 on conflict(record_id) do update set hotel=excluded.hotel,approved_amount=excluded.approved_amount,attachment=excluded.attachment,
  approved_by=excluded.approved_by,approved_by_name=excluded.approved_by_name,approved_at=now(),version=book_owner_approvals.version+1
 returning * into saved;
 insert into public.book_owner_approval_audit(kind,hotel,apartment,record_id,actor_id,previous,current)
 values('aprovacao',r.hotel,r.data->>'apartamento',target_id,actor.id,case when previous.record_id is null then null else to_jsonb(previous) end,to_jsonb(saved));
 insert into public.book_flow_events(source,record_id,actor_id,actor_name,action,previous,current)
 values('ordensServico',target_id,actor.id,actor.nome,'Aprovado pelo proprietário',case when previous.record_id is null then null else jsonb_build_object('valor',previous.approved_amount) end,jsonb_build_object('valor',saved.approved_amount,'anexo',saved.attachment));
 return to_jsonb(saved);
end $$;

-- Vale para todos os caminhos de gravação do card (book_commit, etapa, reabertura, edição).
-- Importação e manutenção feitas pelo dono do banco (sem usuário logado) não passam por aqui.
create or replace function public.book_validate_service_rules()
returns trigger language plpgsql security definer set search_path='' as $$
declare cost numeric; allowed numeric; status_changed boolean;
begin
 if new.collection<>'ordensServico' or auth.uid() is null then return new; end if;
 if new.data ? 'tipoServico' and new.data->'tipoServico'<>'null'::jsonb and (jsonb_typeof(new.data->'tipoServico')<>'string'
  or not exists(select 1 from public.book_service_types t where t.code=new.data->>'tipoServico')) then raise sqlstate '22023' using message='Tipo de serviço inválido.'; end if;
 if new.data ? 'tipoServicoOriginal' and new.data->'tipoServicoOriginal'<>'null'::jsonb and (jsonb_typeof(new.data->'tipoServicoOriginal')<>'string' or length(new.data->>'tipoServicoOriginal')>200) then raise sqlstate '22023' using message='Tipo original inválido.'; end if;
 -- O tipo original do Pipefy fica como veio.
 if tg_op='UPDATE' and coalesce(old.data->'tipoServicoOriginal','null'::jsonb)<>'null'::jsonb and new.data->'tipoServicoOriginal' is distinct from old.data->'tipoServicoOriginal' then raise sqlstate '42501' using message='O tipo original do Pipefy não pode ser alterado.'; end if;
 status_changed:=tg_op='INSERT' or old.data->>'status' is distinct from new.data->>'status';
 -- Decisão 2A: finalizam os assistentes administrativos e a supervisão (e o mestre).
 if new.data->>'status'='Finalizada' and status_changed and not (public.book_is_master() or public.book_in_sector(array['administrativo','supervisao'])) then
  raise sqlstate '42501' using message='Somente assistentes administrativos e supervisão finalizam cards.'; end if;
 -- Decisão 6A: acima do limite, avançar ou finalizar exige a aprovação. Reabrir não é bloqueado.
 -- Respostas 2B e 3A: vale qualquer que seja quem paga; valor igual ao limite segue direto.
 if new.data->>'status' in ('Em andamento','Finalizada') and (tg_op='INSERT' or old.data->>'status' is distinct from 'Finalizada') then
  cost:=public.book_owner_card_cost(new.data);
  if status_changed or tg_op='INSERT' or cost>public.book_owner_card_cost(old.data) then
   allowed:=public.book_owner_limit_for(new.hotel,new.data->>'apartamento');
   if allowed is not null and cost>allowed and not exists(select 1 from public.book_owner_approvals a where a.record_id=new.id and a.approved_amount>=cost) then
    raise sqlstate '22023' using message='Custo acima do limite do proprietário: marque "Aprovado pelo proprietário" com o print antes de avançar.'; end if;
  end if;
 end if;
 return new;
end $$;
revoke all on function public.book_validate_service_rules() from public,anon,authenticated;
drop trigger if exists book_service_rules on public.book_records;
create trigger book_service_rules before insert or update on public.book_records for each row execute function public.book_validate_service_rules();

-- O print da aprovação pode ser aberto por quem vê o card e não pode ser limpo do Storage.
do $$ begin
 if to_regprocedure('public.book_can_read_file_v32(text)') is null then alter function public.book_can_read_file(text) rename to book_can_read_file_v32; end if;
 if to_regprocedure('public.book_file_in_use_v32(text)') is null then alter function public.book_file_in_use(text) rename to book_file_in_use_v32; end if;
end $$;
revoke all on function public.book_can_read_file_v32(text),public.book_file_in_use_v32(text) from public,anon,authenticated;
create or replace function public.book_can_read_file(filename text)
returns boolean language sql stable security definer set search_path='' as $$
 select public.book_can_read_file_v32(filename) or (public.book_is_admin() and exists(select 1 from public.book_owner_approvals a
  where a.attachment->>'dados'='/api/files/'||filename and public.book_flow_can('ordensServico',a.record_id)));
$$;
create or replace function public.book_file_in_use(filename text)
returns boolean language sql stable security definer set search_path='' as $$
 select public.book_file_in_use_v32(filename) or exists(select 1 from public.book_owner_approvals a where a.attachment->>'dados'='/api/files/'||filename)
  or exists(select 1 from public.book_owner_approval_audit a where a.previous#>>'{attachment,dados}'='/api/files/'||filename);
$$;
-- Rebind the policies: a function rename preserves its OID.
drop policy if exists book_scoped_files on storage.objects;
create policy book_scoped_files on storage.objects as restrictive for select to authenticated using(bucket_id<>'book-attachments' or public.book_can_read_file(name));
drop policy if exists book_cleanup_files on storage.objects;
create policy book_cleanup_files on storage.objects for delete to authenticated using(bucket_id='book-attachments' and (storage.foldername(name))[1]=auth.uid()::text and not public.book_file_in_use(name));
revoke all on function public.book_owner_limit_value(text),public.book_owner_limit_for(text,text),public.book_owner_card_cost(jsonb),public.book_owner_limit_set(text,text,text,bigint),
 public.book_owner_approval_mark(text,bigint,text,text,text),public.book_can_read_file(text),public.book_file_in_use(text) from public,anon;
grant execute on function public.book_owner_limit_value(text),public.book_owner_limit_for(text,text),public.book_owner_card_cost(jsonb),public.book_owner_limit_set(text,text,text,bigint),
 public.book_owner_approval_mark(text,bigint,text,text,text),public.book_can_read_file(text),public.book_file_in_use(text) to authenticated;
notify pgrst,'reload schema';
commit;
