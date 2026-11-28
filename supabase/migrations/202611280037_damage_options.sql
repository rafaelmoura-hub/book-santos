-- Quebras (decisões do Rafael de 28/11/2026):
-- * "Quem informou" ganha Patrimônio, Proprietário e Comentários;
-- * situação da cobrança ganha Pago e Pago pelo AirCover (V6A);
-- * o card de serviço gerado pela quebra leva item, quantidade e valor na descrição (V5A).
-- Recria book_process_save e book_process_service iguais às da migração 14, mudando só esses pontos.
-- Não depende das migrações 30 a 36 (nenhuma delas mexe nestas funções); pode ser reaplicada.
begin;
do $$ begin if to_regprocedure('public.book_release_status()') is null then raise exception 'Aplique a migração 29 primeiro.'; end if; end $$;
create or replace function public.book_process_save(process_id uuid,process_kind text,expected_version bigint,site text,unit text,new_phase text,document jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare previous public.book_processes; actor public.book_profiles; item jsonb; k text; v jsonb; required_fields text[]; allowed_fields text[]; choices text[];
begin
 if not public.book_process_can(process_kind,site) then raise sqlstate '42501' using message='Sem acesso a este processo.'; end if;
 if process_id is null or expected_version is null or expected_version<0 or new_phase is null or not new_phase=any(public.book_process_phases(process_kind)) or jsonb_typeof(document) is distinct from 'object' or coalesce(length(trim(document->>'titulo')),0) not between 1 and 160 or document->>'observacoes' is null or length(document->>'observacoes')>8000 or document->>'prioridade' is null or document->>'prioridade' not in ('Normal','Alta','Urgente') or jsonb_typeof(document->'checks') is distinct from 'object' or jsonb_typeof(document->'anexos') is distinct from 'array' or jsonb_array_length(document->'anexos')>20 then raise sqlstate '22023' using message='Processo incompleto.'; end if;
 if site is not null and not exists(select 1 from public.book_apartments where hotel=site and apartment=unit) or site is null and (unit is not null or jsonb_array_length(document->'anexos')>0) then raise sqlstate '22023' using message='Selecione um apartamento do catálogo para este processo e seus anexos.'; end if;
 if nullif(document->>'prazo','') is not null then
  if document->>'prazo' !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$' then raise sqlstate '22023' using message='Prazo inválido.'; end if;perform (document->>'prazo')::date;
 end if;
 if nullif(document->>'responsavel','') is not null and not exists(select 1 from public.book_profiles p where p.id::text=document->>'responsavel' and p.funcao='adm' and (p.mestre or site is null or exists(select 1 from public.book_hotel_access a where a.user_id=p.id and public.book_hotel_name(a.hotel)=public.book_hotel_name(site))) and (p.mestre or (case when process_kind='desempenho' then 'avaliacoes' else process_kind end)=any(p.tabs))) then raise sqlstate '22023' using message='Responsável sem acesso ao processo.'; end if;
 required_fields:=case process_kind when 'reservas' then array['cliente','canal','checkin','checkout','hospedes'] when 'onboarding' then array['cliente'] when 'projetos' then array['categoria'] when 'compras' then array['itens','quantidade'] when 'danos' then array['item','quantidade','origem'] when 'desempenho' then array['funcionario','inicio','fim'] end;
 if exists(select 1 from unnest(required_fields) field where nullif(trim(document->>field),'') is null) then raise sqlstate '22023' using message='Preencha os campos obrigatórios do processo.'; end if;
 allowed_fields:=array['titulo','observacoes','prioridade','responsavel','prazo','anexos','checks']||case process_kind
 when 'reservas' then array['cliente','canal','codigo','checkin','checkout','hospedes','contato','nomeContrato']
 when 'onboarding' then array['cliente','email','telefone','tipoPessoa','pets','capacidade','enxoval','peculiaridades','pendencias']
 when 'projetos' then array['categoria','inicio','conclusao','custoPrevisto','custoReal','resultados']
 when 'compras' then array['itens','quantidade','servicoId','fornecedor','valorEstimado','valorFinal','pagador']
 when 'danos' then array['item','quantidade','hospede','canal','codigo','origem','cobrar','cobranca','valor']
 when 'desempenho' then array['funcionario','inicio','fim','pontosFortes','melhorias','plano','reuniao'] end;
 for k,v in select * from jsonb_each(document) loop
  if not k=any(allowed_fields) or k not in ('anexos','checks','responsavel') and (jsonb_typeof(v)<>'string' or length(v#>>'{}')>case when k='observacoes' then 8000 else 4000 end) then raise sqlstate '22023' using message='Campo de processo inválido.'; end if;
  if k in ('checkin','checkout','inicio','fim','conclusao','reuniao') and nullif(v#>>'{}','') is not null then
   if (v#>>'{}') !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$' then raise sqlstate '22023' using message='Data inválida.'; end if;perform (v#>>'{}')::date;
  end if;
  if k in ('quantidade','capacidade','hospedes') and nullif(v#>>'{}','') is not null and ((v#>>'{}')::numeric<=0 or (v#>>'{}')::numeric>10000) then raise sqlstate '22023' using message='Quantidade inválida.'; end if;
  if k in ('custoPrevisto','custoReal','valorEstimado','valorFinal','valor') and nullif(v#>>'{}','') is not null then perform public.book_money(v,true); end if;
  if k in ('capacidade','hospedes') and nullif(v#>>'{}','') is not null and (v#>>'{}')::numeric<>trunc((v#>>'{}')::numeric) then raise sqlstate '22023' using message='Informe um número inteiro de hóspedes.'; end if;
  choices:=case k when 'canal' then array['Site','Airbnb','Booking','Direta','Outro'] when 'categoria' then array['Operação','Manutenção','Tecnologia','Melhorias','Outro'] when 'origem' then array['Vistoria','Governança','Hóspede','Atendimento','Patrimônio','Proprietário','Comentários','Outro'] when 'tipoPessoa' then array['Pessoa física','Pessoa jurídica'] when 'pets' then array['Não informado','Sim','Não'] when 'cobrar' then array['A avaliar','Sim','Não'] when 'cobranca' then array['Não definida','Cobrando','Pago','Pago pelo AirCover','Assumido pelo hóspede','Negado pelo hóspede','Encerrada'] when 'pagador' then array['A definir','BOOK TESK','Proprietário','Hóspede','Airbnb','Fundo de danos','Governança','Compartilhado'] else null end;
  if choices is not null and nullif(v#>>'{}','') is not null and not (v#>>'{}')=any(choices) then raise sqlstate '22023' using message='Opção de cadastro inválida.'; end if;
 end loop;
 if exists(select 1 from jsonb_each(document->'checks') where jsonb_typeof(value)<>'boolean' or length(key)>120) or (select count(*) from jsonb_each(document->'checks'))>20 then raise sqlstate '22023' using message='Checklist inválido.'; end if;
 if process_kind='reservas' then
  if (document->>'checkout')::date<=(document->>'checkin')::date or document->>'canal' not in ('Site','Airbnb','Booking','Direta','Outro') then raise sqlstate '22023' using message='Período ou canal inválido.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('book-reservation:'||site||':'||unit,0));
  if new_phase<>'Cancelada' and exists(select 1 from public.book_processes p where p.kind='reservas' and p.id<>process_id and p.hotel=site and p.apartment=unit and p.phase<>'Cancelada' and (p.data->>'checkin')::date<(document->>'checkout')::date and (p.data->>'checkout')::date>(document->>'checkin')::date) then raise sqlstate 'PT409' using message='Já existe reserva neste apartamento e período. Confira antes de confirmar.'; end if;
  if new_phase in ('Pronta para check-in','Autorizada') and not coalesce((document#>>'{checks,Documentos conferidos}')::boolean,false) then raise sqlstate '22023' using message='Confira os documentos antes de autorizar o check-in.'; end if;
 end if;
 if process_kind='desempenho' and ((document->>'fim')::date<(document->>'inicio')::date or not exists(select 1 from public.book_profiles where id::text=document->>'funcionario' and funcao='adm')) then raise sqlstate '22023' using message='Funcionário ou período inválido.'; end if;
 if process_kind='compras' and nullif(document->>'servicoId','') is not null and (document->>'servicoId' !~ '^[0-9]{1,16}$' or not public.book_flow_can('ordensServico',document->>'servicoId') or not exists(select 1 from public.book_records where collection='ordensServico' and id=document->>'servicoId' and public.book_hotel_name(hotel)=public.book_hotel_name(site) and data->>'apartamento'=unit)) then raise sqlstate '42501' using message='Card de serviço indisponível ou de outro apartamento.'; end if;
 if process_kind='projetos' and nullif(document->>'inicio','') is not null and nullif(document->>'conclusao','') is not null and (document->>'conclusao')::date<(document->>'inicio')::date then raise sqlstate '22023' using message='Conclusão anterior ao início.'; end if;
 for item in select value from jsonb_array_elements(document->'anexos') loop
  if item->>'nome' is null or length(item->>'nome')>200 or item->>'dados' is null or left(item->>'dados',11)<>'/api/files/' or split_part(substr(item->>'dados',12),'/',2)<>site or not public.book_can_read_file(substr(item->>'dados',12)) or not exists(select 1 from storage.objects where bucket_id='book-attachments' and name=substr(item->>'dados',12)) then raise sqlstate '42501' using message='Anexo indisponível.'; end if;
 end loop;
 perform pg_advisory_xact_lock(hashtextextended('book-process:'||process_id::text,0));
 select * into previous from public.book_processes where id=process_id for update;
 if previous.id is not null and (previous.kind<>process_kind or previous.hotel is distinct from site or previous.apartment is distinct from unit) then raise sqlstate '22023' using message='Tipo e apartamento do processo não podem ser alterados.'; end if;
 if coalesce(previous.version,0)<>expected_version then raise sqlstate 'PT409' using message='Processo alterado por outra pessoa. Atualize.'; end if;
 select * into actor from public.book_profiles where id=auth.uid();
 insert into public.book_processes(id,kind,owner_id,hotel,apartment,phase,data) values(process_id,process_kind,actor.id,site,unit,new_phase,document)
 on conflict(id) do update set phase=excluded.phase,data=excluded.data,version=book_processes.version+1,updated_at=now();
 insert into public.book_flow_events(source,record_id,actor_id,actor_name,action,previous,current) values('process',process_id::text,actor.id,actor.nome,case when previous.id is null then 'Criado' when previous.phase<>new_phase then 'Etapa alterada' else 'Atualizado' end,case when previous.id is null then null else jsonb_build_object('phase',previous.phase,'data',previous.data) end,jsonb_build_object('phase',new_phase,'data',document));
end $$;
create or replace function public.book_process_service(source_name text,target_id text,expected_version bigint,record_id text)
returns text language plpgsql security definer set search_path='' as $$
declare p public.book_processes; r public.book_records; doc jsonb; actor public.book_profiles; existing text; title text; description text;
begin
 if not public.book_can_tab('os') or source_name not in ('process','vistorias') or not public.book_flow_can(source_name,target_id,true) then raise sqlstate '42501' using message='Sem permissão para criar serviço.'; end if;
 perform pg_advisory_xact_lock(72491001);
 perform pg_advisory_xact_lock(hashtextextended('book-process:'||target_id,0));
 if source_name='process' then
  select * into p from public.book_processes where id::text=target_id for update;
  if p.hotel is null then raise sqlstate '22023' using message='Um serviço exige condomínio e apartamento.'; end if;
  if p.service_id is not null then return p.service_id; end if;
  if p.kind='compras' and nullif(p.data->>'servicoId','') is not null then return p.data->>'servicoId'; end if;
  if p.version<>expected_version then raise sqlstate 'PT409' using message='Processo alterado. Atualize.'; end if;
  doc:=jsonb_build_object('hotel',p.hotel,'apartamento',p.apartment,'titulo',p.data->>'titulo','descricao',coalesce(nullif(p.data->>'observacoes',''),p.data->>'titulo'),'anexos',p.data->'anexos','processId',p.id,'origem',p.kind);
  -- Decisão V5A: o card gerado pela quebra leva item, quantidade e valor do dano no começo da descrição.
  if p.kind='danos' then
   doc:=jsonb_set(doc,'{descricao}',to_jsonb('Item: '||coalesce(p.data->>'item','')||' · Quantidade: '||coalesce(p.data->>'quantidade','')||coalesce(' · Valor do dano: R$ '||replace(nullif(p.data->>'valor',''),'.',','),'')||E'\n'||(doc->>'descricao')));
  end if;
 else
  select service_id into existing from public.book_inspection_services where inspection_id=target_id;
  if existing is not null then return existing; end if;
  select * into r from public.book_records where collection='vistorias' and id=target_id for update;
  if r.version<>expected_version then raise sqlstate 'PT409' using message='Vistoria alterada. Atualize.'; end if;
  select string_agg(g.key||' / '||i.key,E'\n') into description from jsonb_each(r.data->'checklist') g cross join lateral jsonb_each_text(g.value) i where i.value='Com problema';
  doc:=jsonb_build_object('hotel',r.data->>'hotel','apartamento',r.data->>'apartamento','titulo','Pendências da vistoria # '||target_id,'descricao',coalesce(description,'Revisar observações da vistoria')||E'\n'||coalesce(r.data->>'observacoes',''),'anexos',coalesce(r.data->'fotos','[]'),'vistoriaId',target_id,'origem','Vistoria');
 end if;
 if record_id is null or record_id!~'^[0-9]{1,16}$' or expected_version is null then raise sqlstate '22023' using message='Identificador inválido.'; end if;
 doc:=doc||jsonb_build_object('id',record_id,'status','Aberta','prioridade','Normal','data',to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM-DD'));
 perform public.book_commit(jsonb_build_array(jsonb_build_object('collection','ordensServico','id',record_id,'version',0,'data',doc)));
 if source_name='process' then update public.book_processes set service_id=record_id,version=version+1,updated_at=now() where id::text=target_id;
 else insert into public.book_inspection_services(inspection_id,service_id) values(target_id,record_id);end if;
 select * into actor from public.book_profiles where id=auth.uid();
 insert into public.book_flow_events(source,record_id,actor_id,actor_name,action,current) values(source_name,target_id,actor.id,actor.nome,'Serviço vinculado',jsonb_build_object('service_id',record_id));
 return record_id;
end $$;
revoke all on function public.book_process_save(uuid,text,bigint,text,text,text,jsonb),public.book_process_service(text,text,bigint,text) from public,anon;
grant execute on function public.book_process_save(uuid,text,bigint,text,text,text,jsonb),public.book_process_service(text,text,bigint,text) to authenticated;
commit;
