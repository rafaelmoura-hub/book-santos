-- Regras do card de serviço (28/11/2026). Pode ser reaplicada.
--
-- 1. Finalizar exige anexo e comentário: gatilho novo book_service_rules_card (função nova
--    book_validate_card_rules). Ao passar um card para 'Finalizada' com usuário logado, exige pelo
--    menos 1 anexo (data.anexos ou data.fechamento.fotos) e pelo menos 1 comentário não apagado em
--    book_flow_events. Card importado (data.importacao já gravado antes desta gravação) fica de fora.
--    Usuário logado não cria nem altera data.importacao (senão bastaria gravar o campo para escapar).
--    O nome do gatilho faz ele rodar logo depois de book_service_rules (33): quem não pode finalizar
--    recebe primeiro a mensagem de permissão.
-- 2. Apagar comentário: colunas novas book_flow_events.deleted_at e deleted_by, tabela nova
--    book_flow_deleted_comments (texto original, só o mestre lê) e função nova
--    book_flow_comment_delete(bigint). A linha do evento fica; o texto sai dela porque
--    book_flow_events é lida direto por quem vê o card (política da 14).
-- 3. Manutenção só anexa e comenta: no mesmo gatilho, quem está no setor 'manutencao' e não é
--    mestre nem do 'administrativo' ou 'supervisao' não cria card e, ao gravar, só acrescenta itens
--    em data.anexos. Vale para todos os caminhos que gravam o card (book_commit, etapa, prazo,
--    edição, reabertura). Comentar continua por book_flow_comment (sem mudança).
-- 4. Conferência: book_flow_save aceita as chaves booleanas servicoAprovado, fotosAnexadas,
--    fotosAoProprietario e financeiroCiente em meta.data. Só guarda; não exige nada para finalizar.
--
-- Funções recriadas (copiadas da versão mais recente, mudando só o indicado):
-- * book_flow_save: copiada da 18 (202610290018_card_states.sql). Mudou só a lista de chaves
--   aceitas e a lista das booleanas (mais as 4 de conferência).
-- * book_flow_details: copiada da 14 (202610280014_routine.sql). Mudou só a montagem de 'events':
--   comentário apagado sai com body vazio, previous/current nulos e "apagado": true; os demais
--   eventos ganham "apagado": false.
begin;
do $$ begin
 if to_regprocedure('public.book_hotel_folder(text)') is null or to_regprocedure('public.book_finance_payers(date,date)') is null
  or to_regprocedure('public.book_in_sector(text[])') is null or to_regprocedure('public.book_validate_service_rules()') is null then
  raise exception 'Aplique as migrações até a 43 primeiro.';
 end if;
end $$;

-- 2. Comentário apagado: a linha fica, marcada.
alter table public.book_flow_events add column if not exists deleted_at timestamptz;
alter table public.book_flow_events add column if not exists deleted_by uuid;
-- Texto original do comentário apagado, para auditoria. Sem chave estrangeira de propósito: as
-- cargas de histórico (scripts/history-import.sql e restore-history.sql) apagam book_flow_events.
create table if not exists public.book_flow_deleted_comments(
 event_id bigint primary key,
 source text not null,
 record_id text not null,
 actor_id uuid not null,
 actor_name text not null,
 body text not null,
 previous jsonb,
 current jsonb,
 created_at timestamptz not null,
 deleted_by uuid not null,
 deleted_by_name text not null,
 deleted_at timestamptz not null default now()
);
alter table public.book_flow_deleted_comments enable row level security;
revoke all on public.book_flow_deleted_comments from public,anon,authenticated;
grant select on public.book_flow_deleted_comments to authenticated;
drop policy if exists book_flow_deleted_comments_read on public.book_flow_deleted_comments;
create policy book_flow_deleted_comments_read on public.book_flow_deleted_comments for select to authenticated using(public.book_is_master());

-- 3. Só manutenção: membro de 'manutencao' sem ser mestre nem de 'administrativo' ou 'supervisao'.
create or replace function public.book_maintenance_only()
returns boolean language sql stable security definer set search_path='' as $$
 select public.book_in_sector(array['manutencao']) and not public.book_is_master()
  and not public.book_in_sector(array['administrativo','supervisao']);
$$;
revoke all on function public.book_maintenance_only() from public,anon;
grant execute on function public.book_maintenance_only() to authenticated;

-- 1 e 3: vale para todos os caminhos de gravação do card. Importação e manutenção feitas pelo dono do
-- banco (sem usuário logado) não passam por aqui, como em book_validate_service_rules (33).
create or replace function public.book_validate_card_rules()
returns trigger language plpgsql security definer set search_path='' as $$
declare old_files jsonb; new_files jsonb; files integer; commented boolean; missing text[];
begin
 if new.collection<>'ordensServico' or auth.uid() is null then return new; end if;
 -- book_commit grava com insert ... on conflict do update: no card que já existe, o gatilho de
 -- INSERT também roda antes do de UPDATE. As regras ficam só no UPDATE, que tem o old.
 if tg_op='INSERT' and exists(select 1 from public.book_records r where r.collection=new.collection and r.id=new.id) then return new; end if;
 if coalesce(new.data->'importacao','null'::jsonb) is distinct from (case when tg_op='INSERT' then 'null'::jsonb else coalesce(old.data->'importacao','null'::jsonb) end) then
  raise sqlstate '42501' using message='Os dados de importação do card não podem ser alterados.'; end if;

 -- 3. Manutenção só acrescenta anexos (os anteriores ficam) e comenta.
 if public.book_maintenance_only() then
  if tg_op='INSERT' then raise sqlstate '42501' using message='A manutenção não cria cards de serviço: só anexa arquivos e comenta nos cards existentes.'; end if;
  if new.data is distinct from old.data then
   old_files:=coalesce(nullif(old.data->'anexos','null'::jsonb),'[]'::jsonb);
   new_files:=coalesce(nullif(new.data->'anexos','null'::jsonb),'[]'::jsonb);
   if jsonb_typeof(old_files)<>'array' or jsonb_typeof(new_files)<>'array' then
    raise sqlstate '42501' using message='A manutenção só pode acrescentar anexos e comentar neste card.'; end if;
   -- Ausente e nulo contam igual: a gravação repõe criadaPor/criadaPorLogin mesmo se o card não tinha.
   if jsonb_strip_nulls(new.data-'anexos') is distinct from jsonb_strip_nulls(old.data-'anexos')
    or exists(select 1 from jsonb_array_elements(old_files) o group by o.value
     having count(*)>(select count(*) from jsonb_array_elements(new_files) n where n.value=o.value)) then
    raise sqlstate '42501' using message='A manutenção só pode acrescentar anexos e comentar. Status, título, custos, fechamento e os outros campos do card são do administrativo e da supervisão.'; end if;
  end if;
 end if;

 -- 1. Finalizar card novo exige anexo e comentário. Card importado (importacao já gravado) não.
 if new.data->>'status'='Finalizada' and (tg_op='INSERT' or old.data->>'status' is distinct from 'Finalizada')
  and coalesce(new.data->'importacao','null'::jsonb)='null'::jsonb then
  files:=case when jsonb_typeof(new.data->'anexos')='array' then jsonb_array_length(new.data->'anexos') else 0 end
   +case when jsonb_typeof(new.data#>'{fechamento,fotos}')='array' then jsonb_array_length(new.data#>'{fechamento,fotos}') else 0 end;
  commented:=exists(select 1 from public.book_flow_events e where e.source='ordensServico' and e.record_id=new.id
   and e.action='Comentário' and e.deleted_at is null);
  missing:=array_remove(array[case when files=0 then 'pelo menos um anexo (foto ou arquivo)' end,
   case when not commented then 'pelo menos um comentário no card' end],null);
  if cardinality(missing)>0 then
   raise sqlstate '22023' using message='Para finalizar o card, inclua '||array_to_string(missing,' e ')||'.'; end if;
 end if;
 return new;
end $$;
revoke all on function public.book_validate_card_rules() from public,anon,authenticated;
drop trigger if exists book_service_rules_card on public.book_records;
create trigger book_service_rules_card before insert or update on public.book_records for each row
 when (new.collection='ordensServico') execute function public.book_validate_card_rules();

-- 2. Apagar comentário: o autor ou o mestre. Comentário importado do Pipefy, só o mestre.
create or replace function public.book_flow_comment_delete(event_id bigint)
returns void language plpgsql security definer set search_path='' as $$
declare e public.book_flow_events; actor public.book_profiles;
begin
 select * into actor from public.book_profiles where id=auth.uid();
 if actor.id is null then raise sqlstate '42501' using message='Perfil não autorizado.'; end if;
 if event_id is null then raise sqlstate '22023' using message='Comentário inválido.'; end if;
 select * into e from public.book_flow_events f where f.id=event_id;
 if e.id is null or e.action<>'Comentário' or not public.book_flow_can(e.source,e.record_id,true) then
  raise sqlstate '42501' using message='Comentário indisponível.'; end if;
 -- Mesma trava de book_commit para cards: não corre junto com uma finalização do mesmo card.
 if e.source='ordensServico' then perform pg_advisory_xact_lock(72491001); end if;
 select * into e from public.book_flow_events f where f.id=event_id for update;
 if e.deleted_at is not null then raise sqlstate '22023' using message='Este comentário já foi apagado.'; end if;
 if not public.book_is_master() then
  if e.current->>'importacao' is not null then raise sqlstate '42501' using message='Comentário importado do Pipefy: só o mestre apaga.'; end if;
  if e.actor_id is distinct from actor.id then raise sqlstate '42501' using message='Só quem escreveu o comentário (ou o mestre) pode apagá-lo.'; end if;
 end if;
 insert into public.book_flow_deleted_comments(event_id,source,record_id,actor_id,actor_name,body,previous,current,created_at,deleted_by,deleted_by_name)
 values(e.id,e.source,e.record_id,e.actor_id,e.actor_name,e.body,e.previous,e.current,e.created_at,actor.id,actor.nome);
 update public.book_flow_events f set body='',previous=null,current=null,deleted_at=now(),deleted_by=actor.id where f.id=e.id;
end $$;
revoke all on function public.book_flow_comment_delete(bigint) from public,anon;
grant execute on function public.book_flow_comment_delete(bigint) to authenticated;

-- Copiada da 14; mudou só a montagem de 'events' (comentário apagado sem texto).
create or replace function public.book_flow_details(source_name text,target_id text,before_id bigint default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; doc jsonb; base_version bigint;
begin
 if not public.book_flow_can(source_name,target_id) then raise sqlstate '42501' using message='Registro indisponível.'; end if;
 if source_name='process' then select to_jsonb(p),p.version into doc,base_version from public.book_processes p where p.id::text=target_id;
 elsif source_name='feedbacks' then select to_jsonb(f),f.version into doc,base_version from public.book_feedbacks f where f.id::text=target_id;
 else select to_jsonb(r),r.version into doc,base_version from public.book_records r where r.collection=source_name and r.id=target_id;
 end if;
 select jsonb_build_object('record',doc,'recordVersion',base_version,'meta',(select to_jsonb(m) from public.book_flow_meta m where m.source=source_name and m.record_id=target_id),
 'events',coalesce((select jsonb_agg(to_jsonb(e)||case when e.deleted_at is null then jsonb_build_object('apagado',false) else jsonb_build_object('body','','previous',null,'current',null,'apagado',true) end||jsonb_build_object('id',e.id::text) order by e.id desc) from (select * from public.book_flow_events where source=source_name and record_id=target_id and (before_id is null or id<before_id) order by id desc limit 51) e),'[]')) into result;
 return result;
end $$;

-- Copiada da 18; mudou só a lista de chaves (e de booleanas) aceitas em meta.data.
create or replace function public.book_flow_save(source_name text,target_id text,expected_version bigint,expected_record_version bigint,new_phase text,document jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare previous public.book_flow_meta; actor public.book_profiles; record_data jsonb; updated_data jsonb; assigned_login text; actual_version bigint; key text; value jsonb;
begin
 if source_name not in ('ordensServico','vistorias','feedbacks') or not public.book_flow_can(source_name,target_id,true) then raise sqlstate '42501' using message='Sem acesso para alterar esta etapa.'; end if;
 if expected_version is null or expected_version<0 or expected_record_version is null or jsonb_typeof(document) is distinct from 'object' or octet_length(document::text)>16000 then raise sqlstate '22023' using message='Acompanhamento inválido.'; end if;
 if new_phase is null or not new_phase=any(case source_name when 'ordensServico' then array['Novo','Em andamento','Recusa proprietário','Resolvido'] when 'vistorias' then array['Registrada','Em revisão','Concluída'] else array['Feedback','Em andamento','Concluído'] end) then raise sqlstate '22023' using message='Etapa inválida.'; end if;
 for key,value in select * from jsonb_each(document) loop
  if key not in ('origem','prestador','motivo','respostaCliente','resolvidoPor','responsavel','prazo','proprietarioAvisado','centralAvisada','anuncioAtualizado','protocoloAtualizado','servicoAprovado','fotosAnexadas','fotosAoProprietario','financeiroCiente') or (key in ('proprietarioAvisado','centralAvisada','anuncioAtualizado','protocoloAtualizado','servicoAprovado','fotosAnexadas','fotosAoProprietario','financeiroCiente') and jsonb_typeof(value)<>'boolean') or (key not in ('proprietarioAvisado','centralAvisada','anuncioAtualizado','protocoloAtualizado','servicoAprovado','fotosAnexadas','fotosAoProprietario','financeiroCiente') and (jsonb_typeof(value)<>'string' or length(value#>>'{}')>2000)) then raise sqlstate '22023' using message='Campo de acompanhamento inválido.'; end if;
 end loop;
 if source_name='ordensServico' then perform pg_advisory_xact_lock(72491001); end if;
 perform pg_advisory_xact_lock(hashtextextended('book-flow:'||source_name||':'||target_id,0));
 if source_name='feedbacks' then select data,version into record_data,actual_version from public.book_feedbacks where id::text=target_id for update;
 else select data,version into record_data,actual_version from public.book_records where collection=source_name and id=target_id for update;end if;
 if actual_version<>expected_record_version then raise sqlstate 'PT409' using message='O registro mudou. Atualize antes de salvar.'; end if;
 if source_name='ordensServico' and ((new_phase='Resolvido' and record_data->>'status'<>'Finalizada') or (record_data->>'status'='Finalizada' and new_phase<>'Resolvido')) then raise sqlstate '22023' using message='Use o fechamento ou a reabertura do card para alterar a conclusão do serviço.'; end if;
 if new_phase='Recusa proprietário' and coalesce(length(trim(document->>'motivo')),0)<3 then raise sqlstate '22023' using message='Informe o motivo da recusa.'; end if;
 if source_name='feedbacks' and new_phase='Concluído' and (coalesce(length(trim(document->>'respostaCliente')),0)<3 or not exists(select 1 from public.book_profiles p where p.id::text=document->>'resolvidoPor' and p.funcao='adm' and (p.mestre or exists(select 1 from public.book_hotel_access a where a.user_id=p.id and public.book_hotel_name(a.hotel)=public.book_hotel_name(record_data->>'hotel'))))) then raise sqlstate '22023' using message='Informe resposta ao cliente e administrador que resolveu.'; end if;
 select * into previous from public.book_flow_meta where source=source_name and record_id=target_id for update;
 if coalesce(previous.version,0)<>expected_version then raise sqlstate 'PT409' using message='O acompanhamento mudou. Atualize a tela.'; end if;
 if source_name='ordensServico' then
  updated_data:=record_data;
  if document ? 'responsavel' then
   assigned_login:='';
   if nullif(document->>'responsavel','') is not null then
    select login into assigned_login from public.book_profiles p where p.id::text=document->>'responsavel' and p.funcao='adm' and (p.mestre or 'os'=any(p.tabs)) and (p.mestre or exists(select 1 from public.book_hotel_access a where a.user_id=p.id and public.book_hotel_name(a.hotel)=public.book_hotel_name(record_data->>'hotel')));
    if assigned_login is null then raise sqlstate '22023' using message='Responsável sem acesso ao serviço.'; end if;
   end if;
   updated_data:=updated_data||jsonb_build_object('responsavelLogin',assigned_login);
  end if;
  if document ? 'prazo' then
   if nullif(document->>'prazo','') is not null then
    if document->>'prazo' !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$' then raise sqlstate '22023' using message='Prazo inválido.'; end if;perform (document->>'prazo')::date;
   end if;
   updated_data:=updated_data||jsonb_build_object('vencimento',document->>'prazo');
  end if;
  updated_data:=updated_data||jsonb_build_object('status',case new_phase when 'Novo' then 'Aberta' when 'Em andamento' then 'Em andamento' when 'Recusa proprietário' then 'Recusada' else 'Finalizada' end);
  if new_phase='Recusa proprietário' then updated_data:=updated_data||jsonb_build_object('motivoRecusa',trim(document->>'motivo'));end if;
  if updated_data is distinct from record_data then perform public.book_commit(jsonb_build_array(jsonb_build_object('collection',source_name,'id',target_id,'version',actual_version,'data',updated_data)));end if;
 end if;
 select * into actor from public.book_profiles where id=auth.uid();
 insert into public.book_flow_meta(source,record_id,phase,data) values(source_name,target_id,new_phase,document) on conflict(source,record_id) do update set phase=excluded.phase,data=excluded.data,version=book_flow_meta.version+1,updated_at=now();
 insert into public.book_flow_events(source,record_id,actor_id,actor_name,action,previous,current) values(source_name,target_id,actor.id,actor.nome,'Acompanhamento atualizado',case when previous.source is null then null else to_jsonb(previous) end,jsonb_build_object('phase',new_phase,'data',document));
end $$;
notify pgrst,'reload schema';
commit;
