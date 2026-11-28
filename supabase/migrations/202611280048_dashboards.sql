-- Painéis por processo (pacote P4 de 28/11/2026, itens P1 a P12 do inventário), iguais ao protótipo
-- (artifacts/sistema/graficos.part.html). Só acrescenta: uma tabela e cinco funções novas.
-- Não muda nem apaga dado, não redefine função de outra migração e pode ser reaplicada.
-- * book_panel_snapshot: os números do painel pronto de cada processo (abertos, vencidos, série de
--   8 semanas, tempo médio até finalizar, por fase, por condomínio, por urgência e custo por quem
--   paga), com os dados reais. Como é security definer, repete as regras de leitura de cada tabela:
--   administrador, com a aba do processo e só nos condomínios liberados.
-- * book_dashboards: os gráficos que o mestre e os administradores acrescentam ao painel (R13).
--   Quem vê: quem tem a aba do processo. Quem monta e remove: mestre e administradores, só pelas
--   funções. Remover marca removed_at (a linha fica guardada). Sem acesso para anon (regra da 043).
-- Datas de encerramento: cards usam fechamento.finalizadaEm; chamados, fechadaEm; quebras, vistorias
-- e feedbacks, a última mudança da fase (updated_at). "Finalizados" não soma os recusados.
begin;
do $$ begin
 if to_regprocedure('public.book_service_stage(text,text)') is null or to_regprocedure('public.book_finance_date(jsonb)') is null
  or to_regprocedure('public.book_money(jsonb,boolean)') is null or to_regprocedure('public.book_process_can(text,text)') is null
  or to_regprocedure('public.book_can_collection(text,boolean)') is null or to_regclass('public.book_feedbacks') is null then
  raise exception 'Aplique as migrações até a 45 primeiro.';
 end if;
end $$;

create table if not exists public.book_dashboards(
 id uuid primary key default gen_random_uuid(),
 process text not null check(process in ('os','chamados','vistorias','danos','feedbacks')),
 title text not null check(length(trim(title)) between 1 and 80),
 chart text not null check(chart in ('col','hbar','linha','numero')),
 measure text not null check(measure in ('cards','custo')),
 group_by text not null check(group_by in ('fase','condominio','urgencia','pagador','semana')),
 period text not null check(period in ('30','90','365')),
 created_by uuid not null references public.book_profiles(id),
 created_at timestamptz not null default now(),
 removed_by uuid references public.book_profiles(id),
 removed_at timestamptz,
 check(measure='cards' or process='os')
);
create index if not exists book_dashboards_process on public.book_dashboards(process,created_at) where removed_at is null;
alter table public.book_dashboards enable row level security;
revoke all on public.book_dashboards from public,anon,authenticated;
grant select on public.book_dashboards to authenticated;
drop policy if exists book_dashboards_read on public.book_dashboards;
create policy book_dashboards_read on public.book_dashboards for select to authenticated using(
 removed_at is null and public.book_is_admin() and public.book_can_tab(process)
);

-- Data de um campo de texto: ISO com hora (no fuso de São Paulo), ISO só data ou dd/mm/aaaa.
create or replace function public.book_panel_day(value text)
returns date language plpgsql stable set search_path='' as $$
begin
 if value is null then return null; end if;
 if value ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:' then return (value::timestamptz at time zone 'America/Sao_Paulo')::date; end if;
 if value ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' then return public.book_routine_date(left(value,10)); end if;
 if value ~ '^[0-9]{2}/[0-9]{2}/[0-9]{4}' then return make_date(substr(value,7,4)::int,substr(value,4,2)::int,substr(value,1,2)::int); end if;
 return null;
exception when others then return null;
end $$;

create or replace function public.book_panel_snapshot(process_kind text,period_days integer default 30,only_mine boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Sao_Paulo')::date; week0 date; me uuid:=auth.uid(); my_login text; can_cost boolean; result jsonb;
begin
 if process_kind is null or process_kind not in ('os','chamados','vistorias','danos','feedbacks') then raise sqlstate '22023' using message='Processo inválido.'; end if;
 if not public.book_is_admin() or not public.book_can_tab(process_kind) then raise sqlstate '42501' using message='Sem acesso a este processo.'; end if;
 if period_days is null or period_days not in (30,90,365) or only_mine is null then raise sqlstate '22023' using message='Período inválido.'; end if;
 select login into my_login from public.book_profiles where id=me;
 week0:=date_trunc('week',today)::date-49;
 can_cost:=process_kind='os' and public.book_can_tab('financeiro');
 with raw as materialized (
  select r.id,public.book_hotel_name(r.hotel) hotel,public.book_service_stage(r.data->>'status',m.phase) phase,
   coalesce(public.book_panel_day(r.data->>'abertaEm'),public.book_panel_day(r.data->>'data'),(r.updated_at at time zone 'America/Sao_Paulo')::date) opened,
   public.book_panel_day(coalesce(r.data#>>'{fechamento,finalizadaEm}',r.data#>>'{fechamento,data}')) finished_at,
   public.book_routine_date(r.data->>'vencimento') due,r.data->>'prioridade' urgency,
   coalesce(nullif(trim(r.data#>>'{fechamento,responsavelPagamento}'),''),'Sem responsável') payer,
   case when not can_cost then null
    when r.data#>'{fechamento,custoTotal}' is null or r.data#>'{fechamento,custoTotal}'='null'::jsonb
    then public.book_money(r.data#>'{fechamento,valorServico}',false)+public.book_money(r.data#>'{fechamento,valorMaterial}',false)
    else public.book_money(r.data#>'{fechamento,custoTotal}',false) end cost,
   public.book_finance_date(r.data) cost_day,
   (r.owner_id=me or (my_login is not null and r.data->>'responsavelLogin'=my_login)) mine
  from public.book_records r left join public.book_flow_meta m on m.source='ordensServico' and m.record_id=r.id
  where process_kind='os' and r.collection='ordensServico' and public.book_can_collection('ordensServico') and public.book_can_hotel(r.hotel)
  union all
  select r.id,public.book_hotel_name(r.hotel),coalesce(nullif(r.data->>'fase',''),nullif(r.data->>'status',''),'Aberto'),
   coalesce(public.book_panel_day(r.data->>'criadaEm'),public.book_panel_day(r.data->>'data'),(r.updated_at at time zone 'America/Sao_Paulo')::date),
   public.book_panel_day(r.data->>'fechadaEm'),null::date,null::text,null::text,null::numeric,null::date,r.owner_id=me
  from public.book_records r
  where process_kind='chamados' and r.collection='chamados' and public.book_can_collection('chamados') and public.book_can_hotel(r.hotel)
  union all
  select r.id,public.book_hotel_name(r.hotel),coalesce(m.phase,'Registrada'),
   coalesce(public.book_panel_day(r.data->>'data'),(r.updated_at at time zone 'America/Sao_Paulo')::date),
   case when m.phase='Concluída' then (m.updated_at at time zone 'America/Sao_Paulo')::date end,null::date,null::text,null::text,null::numeric,null::date,
   (r.owner_id=me or (my_login is not null and r.data->>'vistoriadorLogin'=my_login))
  from public.book_records r left join public.book_flow_meta m on m.source='vistorias' and m.record_id=r.id
  where process_kind='vistorias' and r.collection='vistorias' and public.book_can_collection('vistorias') and public.book_can_hotel(r.hotel)
  union all
  select p.id::text,public.book_hotel_name(p.hotel),p.phase,(p.created_at at time zone 'America/Sao_Paulo')::date,
   case when p.phase='Arquivado' then (p.updated_at at time zone 'America/Sao_Paulo')::date end,
   public.book_routine_date(p.data->>'prazo'),coalesce(p.data->>'urgencia',p.data->>'prioridade'),null::text,null::numeric,null::date,p.owner_id=me
  from public.book_processes p
  where process_kind='danos' and p.kind='danos' and public.book_process_can('danos',p.hotel)
  union all
  select f.id::text,public.book_hotel_name(f.hotel),coalesce(m.phase,'Feedback'),(f.created_at at time zone 'America/Sao_Paulo')::date,
   case when m.phase='Concluído' then (m.updated_at at time zone 'America/Sao_Paulo')::date end,null::date,null::text,null::text,null::numeric,null::date,f.owner_id=me
  from public.book_feedbacks f left join public.book_flow_meta m on m.source='feedbacks' and m.record_id=f.id::text
  where process_kind='feedbacks' and public.book_can_tab('feedbacks') and public.book_can_hotel(f.hotel)
 ), items as materialized (
  select raw.*,
   case process_kind when 'os' then phase in ('Resolvido','Recusa proprietário') when 'chamados' then phase in ('Fechado','Virou card')
    when 'vistorias' then phase='Concluída' when 'danos' then phase='Arquivado' else phase='Concluído' end closed,
   case process_kind when 'os' then phase='Resolvido' when 'chamados' then phase in ('Fechado','Virou card')
    when 'vistorias' then phase='Concluída' when 'danos' then phase='Arquivado' else phase='Concluído' end done,
   case urgency when 'Normal' then 'Baixa' when 'Alta' then 'Média' when 'Urgente' then 'Alta' else coalesce(nullif(urgency,''),'Não informada') end urgency_label
  from raw where not only_mine or mine
 ), finished as (
  select *,coalesce(finished_at,opened) end_day from items where done
 ), weeks as (
  select w::date start from generate_series(week0,week0+49,interval '7 days') w
 )
 select jsonb_build_object(
  'process',process_kind,'referenceDate',today,'period',period_days,'mine',only_mine,'cost',can_cost,
  'total',(select count(*) from items),
  'open',(select count(*) from items where not closed),
  'overdue',case when process_kind in ('os','danos') then (select count(*) from items where not closed and due<today) end,
  'weeks',(select jsonb_agg(jsonb_build_object('start',w.start,
     'created',(select count(*) from items i where i.opened>=w.start and i.opened<w.start+7),
     'done',(select count(*) from finished f where f.end_day>=w.start and f.end_day<w.start+7)) order by w.start) from weeks w),
  'avgDays',(select round(avg(greatest(0,end_day-opened))::numeric,1) from finished where end_day>today-28 and end_day<=today),
  'avgDaysPrev',(select round(avg(greatest(0,end_day-opened))::numeric,1) from finished where end_day>today-56 and end_day<=today-28),
  'byPhase',coalesce((select jsonb_agg(jsonb_build_object('label',phase,'count',n,'cost',c) order by phase) from (
     select phase,count(*) n,case when can_cost then sum(cost) filter(where cost_day>today-period_days) end c from items group by phase) g),'[]'),
  'byHotel',coalesce((select jsonb_agg(jsonb_build_object('label',hotel,'count',n,'cost',c) order by n desc,hotel) from (
     select coalesce(hotel,'Sem condomínio') hotel,count(*) filter(where not closed) n,case when can_cost then sum(cost) filter(where cost_day>today-period_days) end c
     from items group by 1) g where n>0 or coalesce(c,0)>0),'[]'),
  'byUrgency',coalesce((select jsonb_agg(jsonb_build_object('label',urgency_label,'count',n) order by n desc,urgency_label) from (
     select urgency_label,count(*) n from items where not closed group by 1) g),'[]'),
  'byPayer',case when can_cost then coalesce((select jsonb_agg(jsonb_build_object('label',payer,'count',n,'cost',c) order by c desc,payer) from (
     select payer,count(*) n,sum(cost) c from items where cost_day>today-period_days group by payer) g),'[]') end
 ) into result;
 return result;
end $$;

-- Gráficos acrescentados ao painel de um processo.
create or replace function public.book_dashboard_list(process_kind text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if process_kind is null or process_kind not in ('os','chamados','vistorias','danos','feedbacks') then raise sqlstate '22023' using message='Processo inválido.'; end if;
 if not public.book_is_admin() or not public.book_can_tab(process_kind) then raise sqlstate '42501' using message='Sem acesso a este processo.'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'title',d.title,'chart',d.chart,'measure',d.measure,'group',d.group_by,'period',d.period,
   'createdBy',coalesce(p.nome,''),'createdAt',d.created_at) order by d.created_at,d.id)
  from public.book_dashboards d left join public.book_profiles p on p.id=d.created_by
  where d.process=process_kind and d.removed_at is null),'[]'::jsonb);
end $$;

create or replace function public.book_dashboard_add(process_kind text,chart_title text,chart_type text,chart_measure text,chart_group text,chart_period text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare saved public.book_dashboards;
begin
 if process_kind is null or process_kind not in ('os','chamados','vistorias','danos','feedbacks') then raise sqlstate '22023' using message='Processo inválido.'; end if;
 if not public.book_is_admin() or not public.book_can_tab(process_kind) then raise sqlstate '42501' using message='Só o mestre e os administradores montam painéis.'; end if;
 if chart_title is null or length(trim(chart_title)) not between 1 and 80 or chart_type is null or chart_type not in ('col','hbar','linha','numero')
  or chart_measure is null or chart_measure not in ('cards','custo') or chart_group is null or chart_group not in ('fase','condominio','urgencia','pagador','semana')
  or chart_period is null or chart_period not in ('30','90','365') or (chart_measure='custo' and process_kind<>'os') or (chart_group='pagador' and process_kind<>'os') then
  raise sqlstate '22023' using message='Gráfico inválido.';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('book-dashboard:'||process_kind,0));
 if (select count(*) from public.book_dashboards where process=process_kind and removed_at is null)>=12 then
  raise sqlstate '22023' using message='Limite de 12 gráficos por painel. Remova um antes de adicionar outro.';
 end if;
 insert into public.book_dashboards(process,title,chart,measure,group_by,period,created_by)
  values(process_kind,trim(chart_title),chart_type,chart_measure,chart_group,chart_period,auth.uid()) returning * into saved;
 return jsonb_build_object('id',saved.id,'title',saved.title,'chart',saved.chart,'measure',saved.measure,'group',saved.group_by,'period',saved.period,'createdAt',saved.created_at);
end $$;

create or replace function public.book_dashboard_remove(target_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare row_process text;
begin
 select process into row_process from public.book_dashboards where id=target_id and removed_at is null for update;
 if row_process is null then raise sqlstate '22023' using message='Gráfico inexistente ou já removido.'; end if;
 if not public.book_is_admin() or not public.book_can_tab(row_process) then raise sqlstate '42501' using message='Só o mestre e os administradores montam painéis.'; end if;
 update public.book_dashboards set removed_at=now(),removed_by=auth.uid() where id=target_id;
end $$;

revoke all on function public.book_panel_day(text),public.book_panel_snapshot(text,integer,boolean),public.book_dashboard_list(text),
 public.book_dashboard_add(text,text,text,text,text,text),public.book_dashboard_remove(uuid) from public,anon;
grant execute on function public.book_panel_day(text),public.book_panel_snapshot(text,integer,boolean),public.book_dashboard_list(text),
 public.book_dashboard_add(text,text,text,text,text,text),public.book_dashboard_remove(uuid) to authenticated;
-- Regra da 043: anon não usa as sequências do schema public (esta migração não cria nenhuma).
revoke all on all sequences in schema public from anon;
notify pgrst,'reload schema';
commit;
