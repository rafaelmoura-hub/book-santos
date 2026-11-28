-- Cancelamento do pagamento adiantado (decisão do Arthur, 28/11/2026): um adiantamento lançado por
-- engano pode ser cancelado. Regras (provisórias, as mais conservadoras):
-- - cancela quem hoje pode registrar o adiantamento, com motivo obrigatório (3 a 300 caracteres);
--   quem e quando vêm do banco, e o cancelamento vai para a auditoria e para o histórico do card;
-- - cancela de "a cobrar" ou "cobrado"; "recebido" não cancela (o dinheiro já entrou);
-- - "cancelado" é final: não volta para nenhuma situação nem muda de valor;
-- - adiantamento cancelado deixa de travar o pagador e o custo do card;
-- - depois de cancelado, o card aceita um novo adiantamento (a cobrar), que substitui o cancelado
--   na mesma linha; o cancelado fica inteiro na auditoria (previous) e a versão continua subindo.
-- O backup da 036 lê a tabela inteira, então já leva os cancelados e as colunas novas.
begin;
do $$ begin
 if to_regclass('public.book_owner_advances') is null or to_regprocedure('public.book_owner_advance_save(text,bigint,text,text)') is null then raise exception 'Aplique a migração 36 primeiro.'; end if;
end $$;
alter table public.book_owner_advances add column if not exists cancelled_by uuid references public.book_profiles(id);
alter table public.book_owner_advances add column if not exists cancelled_by_name text;
alter table public.book_owner_advances add column if not exists cancelled_at timestamptz;
alter table public.book_owner_advances add column if not exists cancel_reason text;
-- As checagens da 036 que citam a situação não conhecem "cancelado": troca por versões com nome.
do $$ declare c record; begin
 for c in select conname from pg_constraint where conrelid='public.book_owner_advances'::regclass and contype='c' and pg_get_constraintdef(oid) ~ 'status' loop
  execute format('alter table public.book_owner_advances drop constraint %I',c.conname);
 end loop;
end $$;
alter table public.book_owner_advances drop constraint if exists book_owner_advances_cancel_fields;
alter table public.book_owner_advances drop constraint if exists book_owner_advances_cancel_reason;
alter table public.book_owner_advances add constraint book_owner_advances_status_check check(status in ('a_cobrar','cobrado','recebido','cancelado'));
-- Cancelado guarda a cobrança se ela já tinha acontecido.
alter table public.book_owner_advances add constraint book_owner_advances_charged_status check(case status when 'a_cobrar' then charged_at is null when 'cancelado' then true else charged_at is not null end);
alter table public.book_owner_advances add constraint book_owner_advances_received_status check((status='recebido')=(received_at is not null));
alter table public.book_owner_advances add constraint book_owner_advances_cancel_status check((status='cancelado')=(cancelled_at is not null));
alter table public.book_owner_advances add constraint book_owner_advances_cancel_fields check(num_nonnulls(cancelled_by,cancelled_by_name,cancelled_at,cancel_reason) in (0,4));
alter table public.book_owner_advances add constraint book_owner_advances_cancel_reason check(cancel_reason is null or length(cancel_reason) between 3 and 300);

-- Igual à 036, mais: "cancelado" não muda nem volta; card com adiantamento cancelado aceita um novo
-- registro (a cobrar), com as mesmas regras do primeiro, substituindo o cancelado.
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
 if previous.record_id is null or previous.status='cancelado' then
  if new_status<>'a_cobrar' then
   if previous.status='cancelado' then raise sqlstate '22023' using message='Adiantamento cancelado não volta: registre um novo (a cobrar).'; end if;
   raise sqlstate '22023' using message='Registre primeiro o adiantamento (a cobrar).'; end if;
  if r.data#>>'{fechamento,responsavelPagamento}' is distinct from 'Proprietário' then raise sqlstate '22023' using message='Adiantamento só em serviço pago pelo proprietário.'; end if;
  if value is null or value<=0 then raise sqlstate '22023' using message='Informe o valor a cobrar do proprietário.'; end if;
  if value>public.book_owner_card_cost(r.data) then raise sqlstate '22023' using message='O valor a cobrar não pode passar do custo do card.'; end if;
  if previous.record_id is null then
   insert into public.book_owner_advances(record_id,hotel,amount,advanced_by,advanced_by_name) values(target_id,r.hotel,value,actor.id,actor.nome) returning * into saved;
  else
   update public.book_owner_advances set hotel=r.hotel,amount=value,status='a_cobrar',advanced_by=actor.id,advanced_by_name=actor.nome,advanced_at=now(),
    charged_by=null,charged_by_name=null,charged_at=null,received_by=null,received_by_name=null,received_at=null,
    cancelled_by=null,cancelled_by_name=null,cancelled_at=null,cancel_reason=null,version=version+1
   where record_id=target_id returning * into saved;
  end if;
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

-- Cancelar: mesmo acesso de quem registra; motivo obrigatório; quem e quando vêm do banco.
create or replace function public.book_owner_advance_cancel(target_id text,expected_version bigint,reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.book_records; previous public.book_owner_advances; saved public.book_owner_advances; actor public.book_profiles;
begin
 if not public.book_is_admin() or not public.book_can_tab('os') or not public.book_flow_can('ordensServico',target_id,true) then raise sqlstate '42501' using message='Sem acesso a este card.'; end if;
 if expected_version is null or expected_version<1 then raise sqlstate '22023' using message='Adiantamento inválido.'; end if;
 if coalesce(length(btrim(reason)),0) not between 3 and 300 then raise sqlstate '22023' using message='Informe o motivo do cancelamento (3 a 300 caracteres).'; end if;
 perform pg_advisory_xact_lock(hashtextextended('ordensServico:'||target_id,0));
 select * into r from public.book_records where collection='ordensServico' and id=target_id for update;
 if r.id is null then raise sqlstate '22023' using message='Card inexistente.'; end if;
 select * into previous from public.book_owner_advances where record_id=target_id for update;
 if previous.record_id is null then raise sqlstate '22023' using message='Card sem adiantamento.'; end if;
 if previous.version<>expected_version then raise sqlstate 'PT409' using message='Adiantamento alterado por outra pessoa. Reabra o card.'; end if;
 if previous.status='recebido' then raise sqlstate '42501' using message='Adiantamento já recebido: não pode ser cancelado.'; end if;
 if previous.status='cancelado' then raise sqlstate '42501' using message='Adiantamento já cancelado.'; end if;
 select * into actor from public.book_profiles where id=auth.uid();
 update public.book_owner_advances set status='cancelado',cancelled_by=actor.id,cancelled_by_name=actor.nome,cancelled_at=now(),cancel_reason=btrim(reason),version=version+1
 where record_id=target_id returning * into saved;
 insert into public.book_owner_approval_audit(kind,hotel,apartment,record_id,actor_id,previous,current)
 values('adiantamento',r.hotel,r.data->>'apartamento',target_id,actor.id,to_jsonb(previous),to_jsonb(saved));
 insert into public.book_flow_events(source,record_id,actor_id,actor_name,action,previous,current)
 values('ordensServico',target_id,actor.id,actor.nome,'Adiantamento cancelado',
  jsonb_build_object('situacao',previous.status,'valor',previous.amount),
  jsonb_build_object('situacao',saved.status,'valor',saved.amount,'motivo',saved.cancel_reason));
 return to_jsonb(saved);
end $$;

-- Adiantamento cancelado não trava mais o pagador nem o custo do card.
create or replace function public.book_validate_owner_advance()
returns trigger language plpgsql security definer set search_path='' as $$
declare a public.book_owner_advances;
begin
 if new.collection<>'ordensServico' or auth.uid() is null then return new; end if;
 select * into a from public.book_owner_advances where record_id=new.id and status<>'cancelado';
 if a.record_id is null then return new; end if;
 if new.data#>>'{fechamento,responsavelPagamento}' is distinct from 'Proprietário' then
  raise sqlstate '22023' using message='Card com pagamento adiantado pela Book: o pagador continua sendo o proprietário.'; end if;
 if public.book_owner_card_cost(new.data)<a.amount then
  raise sqlstate '22023' using message='Card com pagamento adiantado pela Book: o custo não pode ficar abaixo do valor a cobrar.'; end if;
 return new;
end $$;
revoke all on function public.book_validate_owner_advance() from public,anon,authenticated;
revoke all on function public.book_owner_advance_save(text,bigint,text,text),public.book_owner_advance_cancel(text,bigint,text) from public,anon;
grant execute on function public.book_owner_advance_save(text,bigint,text,text),public.book_owner_advance_cancel(text,bigint,text) to authenticated;
notify pgrst,'reload schema';
commit;
