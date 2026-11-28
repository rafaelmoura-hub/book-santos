-- Os cinco processos no mesmo quadro (pacotes P2 e P3 do inventário, riscos R3, R4, R5 e R9).
-- Só aditiva: nenhum UPDATE em massa, nada é apagado e os dados que já existem continuam válidos.
--
-- * Chamados com 4 fases (R3): Novo, Em análise, Virou card e Fechado. O status gravado continua
--   Aberto ou Fechado (book_commit_v9 não muda). A fase "Em análise" fica em data.fase; "Virou card"
--   vem da ligação com o card (card de serviço com chamadoId); Fechado continua sendo o status.
--   Chamado Aberto sem fase aparece como Novo. Gatilho novo confere data.fase e data.prioridade.
-- * Vistoria como tarefa com prazo (R4): tabela nova book_inspection_tasks (Caixa de entrada,
--   Fazendo, Concluído). Concluir pede a vistoria registrada (o checklist do real, 93 e 21 itens),
--   que fica ligada à tarefa. As vistorias já registradas aparecem em Concluído.
-- * Feedback com Categoria (R5) e Origem: colunas novas em book_feedbacks, preenchidas por gatilho a
--   partir do documento (book_save_feedback, da 41, não muda). O Grau continua.
-- * Comentários no card (Q21) também em chamado e em tarefa de vistoria: book_flow_can ganha os dois
--   casos (os outros continuam iguais).
-- * Leitura do quadro por fase: book_ticket_page, book_inspection_task_page, book_damage_page e
--   book_feedback_page (security invoker: valem as regras de acesso de cada tabela).
-- Não redefine nenhuma função nem política da 41. Pode ser reaplicada.
begin;
do $$ begin
 if to_regprocedure('public.book_hotel_folder(text)') is null or to_regprocedure('public.book_flow_comment(text,text,text)') is null
 then raise exception 'Aplique as migrações até a 43 primeiro.'; end if;
end $$;

-- ---------- filtros comuns dos quadros ----------
-- search (texto), phase, hotel, urgency (lista de Normal, Alta, Urgente) e late (só vencidos).
create or replace function public.book_board_filters_check(page_offset integer,filters jsonb)
returns void language plpgsql immutable set search_path='' as $$
declare k text;
begin
 if page_offset is null or page_offset<0 or page_offset>100000 or jsonb_typeof(filters) is distinct from 'object' then
  raise sqlstate '22023' using message='Filtro inválido.'; end if;
 for k in select jsonb_object_keys(filters) loop
  if k not in ('search','phase','hotel','urgency','late') then raise sqlstate '22023' using message='Filtro inválido.'; end if;
 end loop;
 if (filters ? 'search' and (jsonb_typeof(filters->'search')<>'string' or length(filters->>'search')>200))
  or (filters ? 'phase' and (jsonb_typeof(filters->'phase')<>'string' or length(filters->>'phase')>60))
  or (filters ? 'hotel' and (jsonb_typeof(filters->'hotel')<>'string' or length(filters->>'hotel')>120))
  or (filters ? 'late' and jsonb_typeof(filters->'late')<>'boolean')
  or (filters ? 'urgency' and (jsonb_typeof(filters->'urgency')<>'array' or jsonb_array_length(filters->'urgency')>3
   or exists(select 1 from jsonb_array_elements(filters->'urgency') u where jsonb_typeof(u)<>'string' or u#>>'{}' not in ('Normal','Alta','Urgente'))))
 then raise sqlstate '22023' using message='Filtro inválido.'; end if;
end $$;
create or replace function public.book_board_urgency(filters jsonb)
returns text[] language sql immutable set search_path='' as $$
 select case when jsonb_typeof(filters->'urgency')='array' and jsonb_array_length(filters->'urgency')>0
  then array(select jsonb_array_elements_text(filters->'urgency')) end;
$$;
revoke all on function public.book_board_filters_check(integer,jsonb),public.book_board_urgency(jsonb) from public,anon;
grant execute on function public.book_board_filters_check(integer,jsonb),public.book_board_urgency(jsonb) to authenticated;

-- ---------- chamados: fase "Em análise" e urgência ----------
-- Confere só os campos novos. Cliente (portal) não define fase nem urgência. Sem usuário (editor
-- SQL ou importação), só confere os valores.
create or replace function public.book_ticket_phase_rules()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.data ? 'fase' and (jsonb_typeof(new.data->'fase')<>'string' or new.data->>'fase' not in ('Novo','Em análise')) then
  raise sqlstate '22023' using message='Fase de chamado inválida.'; end if;
 if new.data ? 'prioridade' and (jsonb_typeof(new.data->'prioridade')<>'string' or new.data->>'prioridade' not in ('Normal','Alta','Urgente')) then
  raise sqlstate '22023' using message='Urgência do chamado inválida.'; end if;
 if (new.data ? 'fase' or new.data ? 'prioridade') and auth.uid() is not null and not public.book_is_admin()
  and (tg_op='INSERT' or new.data->'fase' is distinct from old.data->'fase' or new.data->'prioridade' is distinct from old.data->'prioridade') then
  raise sqlstate '42501' using message='Somente a equipe define fase e urgência do chamado.'; end if;
 return new;
end $$;
revoke all on function public.book_ticket_phase_rules() from public,anon,authenticated;
drop trigger if exists book_ticket_phase_rules on public.book_records;
create trigger book_ticket_phase_rules before insert or update on public.book_records
 for each row when (new.collection='chamados') execute function public.book_ticket_phase_rules();

-- Card de serviço aberto a partir do chamado ("Virou card"). Security definer porque quem tem a aba
-- Chamados nem sempre lê os cards; devolve só o número do card dos chamados que a pessoa vê.
create index if not exists book_records_ticket_card on public.book_records((data->>'chamadoId')) where collection='ordensServico';
create or replace function public.book_ticket_cards()
returns table(ticket_id text,card_id text) language sql stable security definer set search_path='' as $$
 select distinct on (o.data->>'chamadoId') o.data->>'chamadoId',o.id
 from public.book_records o
 join public.book_records t on t.collection='chamados' and t.id=o.data->>'chamadoId' and public.book_can_hotel(t.hotel)
 where o.collection='ordensServico' and nullif(o.data->>'chamadoId','') is not null and public.book_can_tab('chamados')
 order by o.data->>'chamadoId',length(o.id),o.id;
$$;
revoke all on function public.book_ticket_cards() from public,anon;
grant execute on function public.book_ticket_cards() to authenticated;

-- ---------- vistoria como tarefa com prazo ----------
create table if not exists public.book_inspection_tasks(
 id uuid primary key,
 owner_id uuid not null references public.book_profiles(id),
 hotel text not null,
 apartment text not null,
 titulo text not null check(length(btrim(titulo)) between 1 and 120),
 tipo text not null check(tipo in ('Completa','Simplificada')),
 prazo date not null,
 responsavel text not null check(responsavel in ('Administrativo','Manutenção')),
 observacoes text not null default '' check(length(observacoes)<=4000),
 phase text not null default 'Caixa de entrada' check(phase in ('Caixa de entrada','Fazendo','Concluído')),
 inspection_id text,
 version bigint not null default 1,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(phase<>'Concluído' or inspection_id is not null)
);
create index if not exists book_inspection_tasks_hotel on public.book_inspection_tasks(hotel,apartment);
create index if not exists book_inspection_tasks_phase on public.book_inspection_tasks(phase,prazo);
create unique index if not exists book_inspection_tasks_inspection on public.book_inspection_tasks(inspection_id) where inspection_id is not null;
alter table public.book_inspection_tasks enable row level security;
revoke all on public.book_inspection_tasks from public,anon,authenticated;
grant select on public.book_inspection_tasks to authenticated;
drop policy if exists book_inspection_task_access on public.book_inspection_tasks;
create policy book_inspection_task_access on public.book_inspection_tasks for select to authenticated
 using(public.book_can_tab('vistorias') and public.book_can_hotel(hotel));

-- Comentário no card (book_flow_comment e book_flow_details) também em chamado e em tarefa de
-- vistoria. Os outros casos são os mesmos da migração 14.
create or replace function public.book_flow_can(source text,record_id text,writing boolean default false)
returns boolean language sql stable security definer set search_path='' as $$ select case
 when source='process' then exists(select 1 from public.book_processes p where p.id::text=record_id and public.book_process_can(p.kind,p.hotel))
 when source='feedbacks' then public.book_can_tab('feedbacks') and exists(select 1 from public.book_feedbacks f where f.id::text=record_id and public.book_can_hotel(f.hotel))
 when source in ('ordensServico','vistorias') then public.book_can_collection(source,writing) and exists(select 1 from public.book_records r where r.collection=source and r.id=record_id and public.book_can_hotel(r.hotel))
 when source='chamados' then public.book_can_tab('chamados') and exists(select 1 from public.book_records r where r.collection='chamados' and r.id=record_id and public.book_can_hotel(r.hotel))
 when source='inspectionTasks' then public.book_can_tab('vistorias') and exists(select 1 from public.book_inspection_tasks t where t.id::text=record_id and public.book_can_hotel(t.hotel))
 else false end; $$;
revoke all on function public.book_flow_can(text,text,boolean) from public,anon;
grant execute on function public.book_flow_can(text,text,boolean) to authenticated;

create or replace function public.book_inspection_task_save(task_id uuid,expected_version bigint,document jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare previous public.book_inspection_tasks; saved public.book_inspection_tasks; actor public.book_profiles; k text;
begin
 if task_id is null or expected_version is null or expected_version<0 or jsonb_typeof(document) is distinct from 'object' then
  raise sqlstate '22023' using message='Vistoria inválida.'; end if;
 for k in select jsonb_object_keys(document) loop
  if k not in ('titulo','tipo','hotel','apartamento','prazo','responsavel','observacoes') or jsonb_typeof(document->k)<>'string' then
   raise sqlstate '22023' using message='Campo de vistoria inválido.'; end if;
 end loop;
 if not public.book_can_tab('vistorias') or not public.book_can_hotel(document->>'hotel') then
  raise sqlstate '42501' using message='Sem acesso a vistorias deste condomínio.'; end if;
 if coalesce(length(btrim(document->>'titulo')),0) not between 1 and 120 or coalesce(document->>'tipo','') not in ('Completa','Simplificada')
  or coalesce(document->>'responsavel','') not in ('Administrativo','Manutenção') or not public.book_valid_date(document->>'prazo')
  or length(coalesce(document->>'observacoes',''))>4000 then
  raise sqlstate '22023' using message='Preencha tipo, apartamento, prazo e responsável da vistoria.'; end if;
 if not exists(select 1 from public.book_apartments where hotel=document->>'hotel' and apartment=document->>'apartamento') then
  raise sqlstate '22023' using message='Apartamento não cadastrado neste condomínio.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('book-inspection-task:'||task_id::text,0));
 select * into previous from public.book_inspection_tasks where id=task_id for update;
 if previous.id is not null and (previous.hotel<>document->>'hotel' or previous.apartment<>document->>'apartamento') then
  raise sqlstate '22023' using message='O apartamento da vistoria não pode ser alterado.'; end if;
 if coalesce(previous.version,0)<>expected_version then raise sqlstate 'PT409' using message='Vistoria alterada por outra pessoa. Atualize.'; end if;
 select * into actor from public.book_profiles where id=auth.uid();
 insert into public.book_inspection_tasks(id,owner_id,hotel,apartment,titulo,tipo,prazo,responsavel,observacoes)
 values(task_id,actor.id,document->>'hotel',document->>'apartamento',btrim(document->>'titulo'),document->>'tipo',(document->>'prazo')::date,document->>'responsavel',coalesce(document->>'observacoes',''))
 on conflict(id) do update set titulo=excluded.titulo,tipo=excluded.tipo,prazo=excluded.prazo,responsavel=excluded.responsavel,
  observacoes=excluded.observacoes,version=book_inspection_tasks.version+1,updated_at=now()
 returning * into saved;
 insert into public.book_flow_events(source,record_id,actor_id,actor_name,action,previous,current)
 values('inspectionTasks',task_id::text,actor.id,actor.nome,case when previous.id is null then 'Criada' else 'Atualizada' end,
  case when previous.id is null then null else to_jsonb(previous) end,to_jsonb(saved));
 return to_jsonb(saved);
end $$;

-- Troca de fase. Concluído pede a vistoria registrada (checklist) do mesmo apartamento; concluída
-- não volta de fase.
create or replace function public.book_inspection_task_move(task_id uuid,expected_version bigint,new_phase text,inspection text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare previous public.book_inspection_tasks; saved public.book_inspection_tasks; actor public.book_profiles;
begin
 if task_id is null or expected_version is null or coalesce(new_phase,'') not in ('Caixa de entrada','Fazendo','Concluído') then
  raise sqlstate '22023' using message='Fase de vistoria inválida.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('book-inspection-task:'||task_id::text,0));
 select * into previous from public.book_inspection_tasks where id=task_id for update;
 if previous.id is null or not public.book_can_tab('vistorias') or not public.book_can_hotel(previous.hotel) then
  raise sqlstate '42501' using message='Sem acesso a esta vistoria.'; end if;
 if previous.version<>expected_version then raise sqlstate 'PT409' using message='Vistoria alterada por outra pessoa. Atualize.'; end if;
 if previous.phase='Concluído' and new_phase<>'Concluído' then raise sqlstate '22023' using message='Vistoria concluída não volta de fase.'; end if;
 if new_phase='Concluído' then
  if previous.phase='Concluído' and inspection is distinct from previous.inspection_id then raise sqlstate '22023' using message='Vistoria já concluída.'; end if;
  if inspection is null or not exists(select 1 from public.book_records r where r.collection='vistorias' and r.id=inspection
   and public.book_hotel_name(r.hotel)=public.book_hotel_name(previous.hotel) and r.data->>'apartamento'=previous.apartment) then
   raise sqlstate '22023' using message='Preencha o checklist da vistoria para concluir.'; end if;
  if exists(select 1 from public.book_inspection_tasks t where t.inspection_id=inspection and t.id<>task_id) then
   raise sqlstate '22023' using message='Este checklist já concluiu outra vistoria.'; end if;
 elsif inspection is not null then raise sqlstate '22023' using message='O checklist só entra ao concluir.'; end if;
 if previous.phase=new_phase then return to_jsonb(previous); end if;
 update public.book_inspection_tasks set phase=new_phase,inspection_id=case when new_phase='Concluído' then inspection else null end,
  version=version+1,updated_at=now() where id=task_id returning * into saved;
 select * into actor from public.book_profiles where id=auth.uid();
 insert into public.book_flow_events(source,record_id,actor_id,actor_name,action,previous,current)
 values('inspectionTasks',task_id::text,actor.id,actor.nome,'Fase alterada',jsonb_build_object('phase',previous.phase),jsonb_build_object('phase',new_phase,'inspection',saved.inspection_id));
 return to_jsonb(saved);
end $$;
revoke all on function public.book_inspection_task_save(uuid,bigint,jsonb),public.book_inspection_task_move(uuid,bigint,text,text) from public,anon;
grant execute on function public.book_inspection_task_save(uuid,bigint,jsonb),public.book_inspection_task_move(uuid,bigint,text,text) to authenticated;

-- ---------- feedback: Categoria e Origem ----------
alter table public.book_feedbacks add column if not exists category text default null check(category in ('Reclamação','Elogio','Sugestão'));
alter table public.book_feedbacks add column if not exists channel text default null check(channel in ('Airbnb','Site','WhatsApp','Instagram','E-mail'));
create or replace function public.book_feedback_category()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (new.data ? 'categoria' and (jsonb_typeof(new.data->'categoria')<>'string' or nullif(new.data->>'categoria','') not in ('Reclamação','Elogio','Sugestão')))
  or (new.data ? 'origem' and (jsonb_typeof(new.data->'origem')<>'string' or nullif(new.data->>'origem','') not in ('Airbnb','Site','WhatsApp','Instagram','E-mail'))) then
  raise sqlstate '22023' using message='Categoria ou origem do feedback inválida.'; end if;
 new.category:=nullif(new.data->>'categoria','');
 new.channel:=nullif(new.data->>'origem','');
 return new;
end $$;
revoke all on function public.book_feedback_category() from public,anon,authenticated;
drop trigger if exists book_feedback_category on public.book_feedbacks;
create trigger book_feedback_category before insert or update on public.book_feedbacks
 for each row execute function public.book_feedback_category();

-- ---------- leitura do quadro (uma página de 50 por chamada; o servidor pede uma por fase) ----------
-- Cada linha traz a fase, a urgência (Normal, Alta, Urgente ou null), o prazo, o total de
-- comentários e os dados do registro.
create or replace function public.book_ticket_page(page_offset integer default 0,filters jsonb default '{}')
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb; q text:=nullif(btrim(coalesce(filters->>'search','')),''); urg text[]:=public.book_board_urgency(filters);
begin
 if not public.book_can_tab('chamados') then raise sqlstate '42501' using message='Sem acesso aos chamados.'; end if;
 perform public.book_board_filters_check(page_offset,filters);
 with cards as materialized(select * from public.book_ticket_cards()),
 base as materialized(
  select r.id,r.hotel,r.data,r.version,r.owner_id,c.card_id,
   case when r.data->>'status'='Fechado' then 'Fechado' when c.card_id is not null then 'Virou card'
    when r.data->>'fase'='Em análise' then 'Em análise' else 'Novo' end phase,
   nullif(r.data->>'prioridade','') urgency
  from public.book_records r left join cards c on c.ticket_id=r.id
  where r.collection='chamados'),
 selected as materialized(select * from base b where
  (q is null or b.data->>'assunto' ilike '%'||q||'%' or b.data->>'apartamento' ilike '%'||q||'%' or b.hotel ilike '%'||q||'%')
  and (coalesce(filters->>'phase','')='' or b.phase=filters->>'phase')
  and (coalesce(filters->>'hotel','')='' or public.book_hotel_name(b.hotel)=public.book_hotel_name(filters->>'hotel'))
  and (urg is null or b.urgency=any(urg))
  and not coalesce((filters->>'late')::boolean,false)),
 page as(select * from selected order by length(id) desc,id desc limit 50 offset page_offset)
 select jsonb_build_object('rows',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'hotel',p.hotel,'apartment',p.data->>'apartamento','phase',p.phase,
   'urgency',p.urgency,'due',null,'cardId',p.card_id,'version',p.version,'comments',
   (select count(*) from public.book_flow_events e where e.source='chamados' and e.record_id=p.id and e.action='Comentário'),'data',p.data)
   order by length(p.id) desc,p.id desc) from page p),'[]'),'total',(select count(*) from selected)) into result;
 return result;
end $$;

create or replace function public.book_inspection_task_page(page_offset integer default 0,filters jsonb default '{}')
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb; q text:=nullif(btrim(coalesce(filters->>'search','')),''); urg text[]:=public.book_board_urgency(filters);
 today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
 if not public.book_can_tab('vistorias') then raise sqlstate '42501' using message='Sem acesso às vistorias.'; end if;
 perform public.book_board_filters_check(page_offset,filters);
 with base as materialized(
  select 'tarefa' kind,t.id::text id,t.hotel,t.apartment,t.phase,t.titulo,t.tipo,t.prazo,t.responsavel,t.inspection_id,t.version,t.created_at sort_at,
   case when t.phase='Concluído' then null when t.prazo<=today then 'Urgente' when t.prazo<=today+3 then 'Alta' else 'Normal' end urgency,
   to_jsonb(t)||jsonb_build_object('registro',(select r.data from public.book_records r where r.collection='vistorias' and r.id=t.inspection_id)) data,
   'inspectionTasks' source
  from public.book_inspection_tasks t
  union all
  select 'registro',r.id,r.hotel,r.data->>'apartamento','Concluído','Vistoria '||lower(coalesce(r.data->>'tipo','registrada')),r.data->>'tipo',
   case when public.book_valid_date(r.data->>'data') then (r.data->>'data')::date end,r.data->>'responsavel',r.id,r.version,
   coalesce(case when public.book_valid_date(r.data->>'data') then (r.data->>'data')::timestamptz end,'epoch'::timestamptz),null,r.data,'vistorias'
  from public.book_records r
  where r.collection='vistorias' and not exists(select 1 from public.book_inspection_tasks t where t.inspection_id=r.id)),
 selected as materialized(select * from base b where
  (q is null or b.titulo ilike '%'||q||'%' or b.apartment ilike '%'||q||'%' or b.hotel ilike '%'||q||'%')
  and (coalesce(filters->>'phase','')='' or b.phase=filters->>'phase')
  and (coalesce(filters->>'hotel','')='' or public.book_hotel_name(b.hotel)=public.book_hotel_name(filters->>'hotel'))
  and (urg is null or b.urgency=any(urg))
  and (not coalesce((filters->>'late')::boolean,false) or (b.phase<>'Concluído' and b.prazo<today))),
 page as(select * from selected order by case when phase='Concluído' then null else prazo end nulls last,sort_at desc,id desc limit 50 offset page_offset)
 select jsonb_build_object('rows',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'kind',p.kind,'source',p.source,'hotel',p.hotel,'apartment',p.apartment,
   'phase',p.phase,'title',p.titulo,'tipo',p.tipo,'due',p.prazo,'responsavel',p.responsavel,'inspectionId',p.inspection_id,'urgency',p.urgency,
   'version',p.version,'comments',(select count(*) from public.book_flow_events e where e.source=p.source and e.record_id=p.id and e.action='Comentário'),'data',p.data)
   order by case when p.phase='Concluído' then null else p.prazo end nulls last,p.sort_at desc,p.id desc) from page p),'[]'),'total',(select count(*) from selected)) into result;
 return result;
end $$;

create or replace function public.book_damage_page(page_offset integer default 0,filters jsonb default '{}')
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb; q text:=nullif(btrim(coalesce(filters->>'search','')),''); urg text[]:=public.book_board_urgency(filters);
 today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
 if not public.book_can_tab('danos') then raise sqlstate '42501' using message='Sem acesso às quebras.'; end if;
 perform public.book_board_filters_check(page_offset,filters);
 with selected as materialized(select p.* from public.book_processes p where p.kind='danos'
  and (q is null or p.data->>'titulo' ilike '%'||q||'%' or p.data->>'item' ilike '%'||q||'%' or p.apartment ilike '%'||q||'%' or p.hotel ilike '%'||q||'%')
  and (coalesce(filters->>'phase','')='' or p.phase=filters->>'phase')
  and (coalesce(filters->>'hotel','')='' or public.book_hotel_name(p.hotel)=public.book_hotel_name(filters->>'hotel'))
  and (urg is null or p.data->>'prioridade'=any(urg))
  and (not coalesce((filters->>'late')::boolean,false) or (p.phase<>'Arquivado' and case when public.book_valid_date(p.data->>'prazo') then (p.data->>'prazo')::date end<today))),
 page as(select * from selected order by created_at desc,id desc limit 50 offset page_offset)
 select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(p)||jsonb_build_object('urgency',p.data->>'prioridade','due',nullif(p.data->>'prazo',''),
   'comments',(select count(*) from public.book_flow_events e where e.source='process' and e.record_id=p.id::text and e.action='Comentário'))
   order by p.created_at desc,p.id desc) from page p),'[]'),'total',(select count(*) from selected)) into result;
 return result;
end $$;

create or replace function public.book_feedback_page(page_offset integer default 0,filters jsonb default '{}')
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb; q text:=nullif(btrim(coalesce(filters->>'search','')),''); urg text[]:=public.book_board_urgency(filters);
begin
 if not public.book_can_tab('feedbacks') then raise sqlstate '42501' using message='Sem acesso aos feedbacks.'; end if;
 perform public.book_board_filters_check(page_offset,filters);
 with base as materialized(select f.*,coalesce(m.phase,'Feedback') phase,m.data meta,coalesce(m.version,0) meta_version,
   case f.data->>'grau' when 'Crítico' then 'Urgente' when 'Razoável' then 'Alta' when 'Irrelevante' then 'Normal' end urgency
  from public.book_feedbacks f left join public.book_flow_meta m on m.source='feedbacks' and m.record_id=f.id::text),
 selected as materialized(select * from base b where
  (q is null or b.data->>'assunto' ilike '%'||q||'%' or b.data->>'apartamento' ilike '%'||q||'%' or b.hotel ilike '%'||q||'%')
  and (coalesce(filters->>'phase','')='' or b.phase=filters->>'phase')
  and (coalesce(filters->>'hotel','')='' or public.book_hotel_name(b.hotel)=public.book_hotel_name(filters->>'hotel'))
  and (urg is null or b.urgency=any(urg))
  and not coalesce((filters->>'late')::boolean,false)),
 page as(select * from selected order by created_at desc,id desc limit 50 offset page_offset)
 select jsonb_build_object('rows',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'hotel',p.hotel,'apartment',p.data->>'apartamento','phase',p.phase,
   'urgency',p.urgency,'due',null,'category',p.category,'channel',p.channel,'serviceId',p.service_id,'version',p.version,'meta',p.meta,'metaVersion',p.meta_version,
   'createdAt',p.created_at,'comments',(select count(*) from public.book_flow_events e where e.source='feedbacks' and e.record_id=p.id::text and e.action='Comentário'),'data',p.data)
   order by p.created_at desc,p.id desc) from page p),'[]'),'total',(select count(*) from selected)) into result;
 return result;
end $$;
revoke all on function public.book_ticket_page(integer,jsonb),public.book_inspection_task_page(integer,jsonb),
 public.book_damage_page(integer,jsonb),public.book_feedback_page(integer,jsonb) from public,anon;
grant execute on function public.book_ticket_page(integer,jsonb),public.book_inspection_task_page(integer,jsonb),
 public.book_damage_page(integer,jsonb),public.book_feedback_page(integer,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
