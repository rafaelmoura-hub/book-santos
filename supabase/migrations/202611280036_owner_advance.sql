-- Pagamento adiantado pela Book Santos (Rafael, 28/11/2026): o proprietário aprova mas não paga na
-- hora; a Book paga e depois cobra dele. O card registra que foi adiantado, o valor a cobrar e a
-- situação: a cobrar, cobrado, recebido. Quem marcou e quando vêm do banco, nunca da tela.
-- Regras (provisórias, as mais conservadoras): só em card pago pelo proprietário; valor maior que
-- zero e até o custo do card; a situação anda só para frente (a cobrar, cobrado, recebido); o valor
-- muda só enquanto está "a cobrar"; recebido não muda mais. Com adiantamento registrado, o card não
-- troca o pagador nem baixa o custo abaixo do valor a cobrar.
begin;
do $$ begin
 if to_regclass('public.book_owner_approvals') is null or to_regprocedure('public.book_backup_v33(text[])') is null then raise exception 'Aplique as migrações 33 e 34 primeiro.'; end if;
end $$;
create table if not exists public.book_owner_advances(
 record_id text primary key,
 hotel text not null,
 amount numeric(14,2) not null check(amount>0),
 status text not null default 'a_cobrar' check(status in ('a_cobrar','cobrado','recebido')),
 advanced_by uuid not null references public.book_profiles(id),
 advanced_by_name text not null,
 advanced_at timestamptz not null default now(),
 charged_by uuid references public.book_profiles(id),
 charged_by_name text,
 charged_at timestamptz,
 received_by uuid references public.book_profiles(id),
 received_by_name text,
 received_at timestamptz,
 version bigint not null default 1,
 check(num_nonnulls(charged_by,charged_by_name,charged_at) in (0,3)),
 check(num_nonnulls(received_by,received_by_name,received_at) in (0,3)),
 check((status in ('cobrado','recebido'))=(charged_at is not null)),
 check((status='recebido')=(received_at is not null))
);
create index if not exists book_owner_advances_status on public.book_owner_advances(status,hotel);
alter table public.book_owner_advances enable row level security;
revoke all on public.book_owner_advances from public,anon,authenticated;
grant select on public.book_owner_advances to authenticated;
drop policy if exists book_owner_advances_read on public.book_owner_advances;
create policy book_owner_advances_read on public.book_owner_advances for select to authenticated using(public.book_is_admin() and public.book_flow_can('ordensServico',record_id));
-- A auditoria da aprovação também guarda o adiantamento.
alter table public.book_owner_approval_audit drop constraint if exists book_owner_approval_audit_kind_check;
alter table public.book_owner_approval_audit add constraint book_owner_approval_audit_kind_check check(kind in ('limite','aprovacao','adiantamento'));

-- Registrar (situação "a cobrar"), corrigir o valor enquanto está a cobrar, marcar cobrado e recebido.
-- amount pode ser null quando só muda a situação.
create or replace function public.book_owner_advance_save(target_id text,expected_version bigint,amount text,new_status text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.book_records; previous public.book_owner_advances; saved public.book_owner_advances; actor public.book_profiles; value numeric; action_name text;
begin
 if not public.book_is_admin() or not public.book_can_tab('os') or not public.book_flow_can('ordensServico',target_id,true) then raise sqlstate '42501' using message='Sem acesso a este card.'; end if;
 if expected_version is null or expected_version<0 or new_status is null or new_status not in ('a_cobrar','cobrado','recebido') then raise sqlstate '22023' using message='Adiantamento inválido.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('ordensServico:'||target_id,0));
 select * into r from public.book_records where collection='ordensServico' and id=target_id for update;
 if r.id is null then raise sqlstate '22023' using message='Card inexistente.'; end if;
 select * into previous from public.book_owner_advances where record_id=target_id for update;
 if coalesce(previous.version,0)<>expected_version then raise sqlstate 'PT409' using message='Adiantamento alterado por outra pessoa. Reabra o card.'; end if;
 select * into actor from public.book_profiles where id=auth.uid();
 if amount is not null then value:=round(public.book_money(to_jsonb(btrim(amount)),true),2); end if;
 if previous.record_id is null then
  if new_status<>'a_cobrar' then raise sqlstate '22023' using message='Registre primeiro o adiantamento (a cobrar).'; end if;
  if r.data#>>'{fechamento,responsavelPagamento}' is distinct from 'Proprietário' then raise sqlstate '22023' using message='Adiantamento só em serviço pago pelo proprietário.'; end if;
  if value is null or value<=0 then raise sqlstate '22023' using message='Informe o valor a cobrar do proprietário.'; end if;
  if value>public.book_owner_card_cost(r.data) then raise sqlstate '22023' using message='O valor a cobrar não pode passar do custo do card.'; end if;
  insert into public.book_owner_advances(record_id,hotel,amount,advanced_by,advanced_by_name) values(target_id,r.hotel,value,actor.id,actor.nome) returning * into saved;
  action_name:='Adiantado pela Book Santos';
 else
  if previous.status='recebido' then raise sqlstate '42501' using message='Adiantamento já recebido: não muda mais.'; end if;
  if value is not null and value<>previous.amount then
   if previous.status<>'a_cobrar' or new_status<>'a_cobrar' then raise sqlstate '22023' using message='O valor a cobrar só muda antes da cobrança.'; end if;
   if value<=0 then raise sqlstate '22023' using message='Informe o valor a cobrar do proprietário.'; end if;
   if value>public.book_owner_card_cost(r.data) then raise sqlstate '22023' using message='O valor a cobrar não pode passar do custo do card.'; end if;
  end if;
  if new_status=previous.status then
   if value is null or value=previous.amount then return to_jsonb(previous); end if;
   update public.book_owner_advances set amount=value,version=version+1 where record_id=target_id returning * into saved;
   action_name:='Valor a cobrar alterado';
  elsif previous.status='a_cobrar' and new_status='cobrado' then
   update public.book_owner_advances set status='cobrado',charged_by=actor.id,charged_by_name=actor.nome,charged_at=now(),version=version+1 where record_id=target_id returning * into saved;
   action_name:='Cobrado do proprietário';
  elsif previous.status='cobrado' and new_status='recebido' then
   update public.book_owner_advances set status='recebido',received_by=actor.id,received_by_name=actor.nome,received_at=now(),version=version+1 where record_id=target_id returning * into saved;
   action_name:='Recebido do proprietário';
  else
   raise sqlstate '22023' using message='Siga a ordem: a cobrar, cobrado, recebido.';
  end if;
 end if;
 insert into public.book_owner_approval_audit(kind,hotel,apartment,record_id,actor_id,previous,current)
 values('adiantamento',r.hotel,r.data->>'apartamento',target_id,actor.id,case when previous.record_id is null then null else to_jsonb(previous) end,to_jsonb(saved));
 insert into public.book_flow_events(source,record_id,actor_id,actor_name,action,previous,current)
 values('ordensServico',target_id,actor.id,actor.nome,action_name,
  case when previous.record_id is null then null else jsonb_build_object('situacao',previous.status,'valor',previous.amount) end,
  jsonb_build_object('situacao',saved.status,'valor',saved.amount));
 return to_jsonb(saved);
end $$;

-- Card com adiantamento: o pagador continua o proprietário e o custo não fica abaixo do valor a cobrar.
-- Importação e manutenção do dono do banco (sem usuário logado) não passam por aqui.
create or replace function public.book_validate_owner_advance()
returns trigger language plpgsql security definer set search_path='' as $$
declare a public.book_owner_advances;
begin
 if new.collection<>'ordensServico' or auth.uid() is null then return new; end if;
 select * into a from public.book_owner_advances where record_id=new.id;
 if a.record_id is null then return new; end if;
 if new.data#>>'{fechamento,responsavelPagamento}' is distinct from 'Proprietário' then
  raise sqlstate '22023' using message='Card com pagamento adiantado pela Book: o pagador continua sendo o proprietário.'; end if;
 if public.book_owner_card_cost(new.data)<a.amount then
  raise sqlstate '22023' using message='Card com pagamento adiantado pela Book: o custo não pode ficar abaixo do valor a cobrar.'; end if;
 return new;
end $$;
revoke all on function public.book_validate_owner_advance() from public,anon,authenticated;
drop trigger if exists book_owner_advance_rules on public.book_records;
create trigger book_owner_advance_rules before update on public.book_records for each row when (new.collection='ordensServico') execute function public.book_validate_owner_advance();

-- Exportação privada do mestre: adiantamentos saem com os cards.
do $$ begin
 if to_regprocedure('public.book_backup_v35(text[])') is null then alter function public.book_backup(text[]) rename to book_backup_v35;end if;
end $$;
revoke all on function public.book_backup_v35(text[]) from public,anon,authenticated;
create or replace function public.book_backup(selected text[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not public.book_is_master() then raise sqlstate '42501';end if;
 result:=public.book_backup_v35(selected);
 if 'ordensServico'=any(selected) then
  result:=result||jsonb_build_object('owner_advances',coalesce((select jsonb_agg(to_jsonb(a) order by a.record_id) from public.book_owner_advances a),'[]'));
 end if;
 return result;
end $$;
revoke all on function public.book_backup(text[]),public.book_owner_advance_save(text,bigint,text,text) from public,anon;
grant execute on function public.book_backup(text[]),public.book_owner_advance_save(text,bigint,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
