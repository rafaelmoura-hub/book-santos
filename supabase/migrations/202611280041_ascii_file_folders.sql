-- Pasta do condomínio no caminho do anexo só com caracteres que o Supabase Storage aceita.
-- O Storage recusa chave com acento (erro "InvalidKey"), então todo anexo de "Embaré", "Xangô",
-- "Tarumã" e "Casa Boracéia" falhava. A partir daqui o caminho é <usuário>/<pasta>/<uuid>, com
-- <pasta> = book_hotel_folder(condomínio): sem acento e com "_" no lugar de caractere recusado.
-- Para nome já aceito pelo Storage (ex.: "Unlimited", "Lume Alto da Boa Vista") a pasta é o
-- próprio nome, então os arquivos que já existem continuam valendo.
--
-- Funções e políticas recriadas, cada uma copiada da versão mais recente e mudando só a
-- comparação da pasta com o condomínio:
-- * book_catalog_file_valid (migração 16): a pasta precisa ser de um condomínio cadastrado,
--   aceita a pasta nova (book_hotel_from_folder) além do book_hotel_exists(pasta) que já valia;
-- * política book_registered_files em storage.objects (16): idem;
-- * políticas book_upload_files e book_read_files em storage.objects (02): book_can_hotel recebe
--   o condomínio da pasta (coalesce(book_hotel_from_folder(pasta),pasta)) no lugar da pasta;
-- * book_validate_record (09): pasta = book_hotel_folder(hotel do registro);
-- * book_can_read_file_v12 (corpo da 12; renomeada na 13 e chamada pela cadeia v13, v32 e a
--   atual da 33): book_can_hotel recebe o condomínio da pasta;
-- * book_save_feedback (13): pasta = book_hotel_folder(hotel do feedback);
-- * book_process_save (39): pasta = book_hotel_folder(condomínio do processo);
-- * book_owner_approval_mark (33): o print vale se o condomínio da pasta for o do card.
-- Novo: índice único por pasta em book_condominiums (impede "Xangô" e "Xango" juntos).
-- Depende da 39 (book_process_save parte dela); pode ser reaplicada.
begin;
do $$ begin
 if to_regprocedure('public.book_can_read_file_v32(text)') is null or to_regprocedure('public.book_owner_approval_mark(text,bigint,text,text,text)') is null
  or not exists(select 1 from pg_proc where oid=to_regprocedure('public.book_process_save(uuid,text,bigint,text,text,text,jsonb)') and prosrc like '%Administração Condomínio%')
 then raise exception 'Aplique as migrações até a 39 primeiro.'; end if;
end $$;

-- Mesma regra de assets/catalog.js (hotelFolder): tira o acento (NFD sem as marcas combinantes)
-- e troca por "_" o que o Storage recusa. O Storage aceita letras e números ASCII, "_", espaço
-- e ! - . * ' ( ) & $ @ = ; : + , ? ("/" separa as pastas e nunca entra no nome).
create or replace function public.book_hotel_folder(name text)
returns text language sql immutable strict set search_path='' as $$
 select regexp_replace(regexp_replace(normalize(name,NFD),'[̀-ͯ]','','g'),'[^A-Za-z0-9_ !.*''()&$@=;:+,?-]','_','g');
$$;
-- Condomínio dono da pasta; null se nenhum (ou mais de um) condomínio tiver essa pasta.
create or replace function public.book_hotel_from_folder(folder text)
returns text language sql stable security definer set search_path='' as $$
 select case when count(*)=1 then min(c.name) end from public.book_condominiums c where public.book_hotel_folder(c.name)=folder;
$$;
revoke all on function public.book_hotel_folder(text),public.book_hotel_from_folder(text) from public,anon;
grant execute on function public.book_hotel_folder(text),public.book_hotel_from_folder(text) to authenticated;

-- Dois condomínios não podem cair na mesma pasta. Se o banco já tiver, para aqui com os nomes.
do $$
declare clash text;
begin
 select string_agg(names,'; ') into clash from (
  select string_agg(name,', ' order by name) names from public.book_condominiums group by public.book_hotel_folder(name) having count(*)>1
 ) d;
 if clash is not null then raise exception 'Condomínios com a mesma pasta de anexos: %. Renomeie antes de aplicar.',clash; end if;
end $$;
create unique index if not exists book_condominiums_folder on public.book_condominiums(public.book_hotel_folder(name));

-- Migração 16: a pasta precisa ser de um condomínio cadastrado (pasta nova ou o nome exato, como antes).
create or replace function public.book_catalog_file_valid(reference text)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(reference ~ '^/api/files/[a-f0-9-]{36}/[^/]{2,100}/[a-f0-9-]{36}$'
 and (public.book_hotel_from_folder(split_part(reference,'/',5)) is not null or public.book_hotel_exists(split_part(reference,'/',5))),false);
$$;
revoke all on function public.book_catalog_file_valid(text) from public,anon;
grant execute on function public.book_catalog_file_valid(text) to authenticated;
drop policy if exists book_registered_files on storage.objects;
create policy book_registered_files on storage.objects as restrictive for all to authenticated
 using(bucket_id<>'book-attachments' or public.book_hotel_from_folder(split_part(name,'/',2)) is not null or public.book_hotel_exists(split_part(name,'/',2)))
 with check(bucket_id<>'book-attachments' or public.book_hotel_from_folder(split_part(name,'/',2)) is not null or public.book_hotel_exists(split_part(name,'/',2)));

-- Migração 02: envio e leitura pelo Storage usam o condomínio dono da pasta.
drop policy if exists book_upload_files on storage.objects;
create policy book_upload_files on storage.objects for insert to authenticated with check (
  bucket_id='book-attachments' and (storage.foldername(name))[1]=auth.uid()::text
  and public.book_can_hotel(coalesce(public.book_hotel_from_folder((storage.foldername(name))[2]),(storage.foldername(name))[2]))
);
drop policy if exists book_read_files on storage.objects;
create policy book_read_files on storage.objects for select to authenticated using (
  bucket_id='book-attachments' and public.book_can_hotel(coalesce(public.book_hotel_from_folder((storage.foldername(name))[2]),(storage.foldername(name))[2]))
  and ((storage.foldername(name))[1]=auth.uid()::text or public.book_is_admin())
);

-- Migração 09: o anexo do registro precisa estar na pasta do condomínio do registro.
create or replace function public.book_validate_record()
returns trigger language plpgsql security definer set search_path=''
as $$
declare group_value jsonb; answer jsonb; file_value jsonb; filename text;
begin
  if new.collection in ('chamados','ordensServico','vistorias') then
    if not exists(select 1 from public.book_apartments where hotel=new.hotel and apartment=new.data->>'apartamento') and not exists(
      select 1 from public.book_records previous where previous.collection=new.collection and previous.id=new.id
      and previous.hotel=new.hotel and previous.data->>'apartamento'=new.data->>'apartamento'
    ) then
      raise sqlstate '22023' using message='Apartamento não cadastrado neste hotel.';
    end if;
  end if;
  if new.collection='chamados' and
    (length(new.data->>'assunto')>100 or length(new.data->>'descricao')>2000) then
    raise sqlstate '22023' using message='Assunto ou descrição acima do limite.';
  end if;
  if new.collection='ordensServico' then
    if nullif(new.data->>'vencimento','') is not null and not public.book_valid_date(new.data->>'vencimento') then
      raise sqlstate '22023' using message='Vencimento inválido.';
    end if;
    if nullif(new.data#>>'{fechamento,data}','') is not null and not public.book_valid_date(new.data#>>'{fechamento,data}') then
      raise sqlstate '22023' using message='Data de fechamento inválida.';
    end if;
  end if;
  if new.collection='vistorias' then
    if not public.book_valid_date(new.data->>'data') or
      coalesce(length(trim(new.data->>'responsavel')),0) not between 1 and 120 or
      coalesce(new.data->>'tipo','') not in ('Simplificada','Completa') or
      jsonb_typeof(new.data->'checklist') is distinct from 'object' or new.data->'checklist'='{}'::jsonb or
      jsonb_typeof(new.data->'fotos') is distinct from 'array' or jsonb_array_length(new.data->'fotos')>20 then
      raise sqlstate '22023' using message='Preencha data, responsável, tipo e checklist da vistoria.';
    end if;
    for group_value in select value from jsonb_each(new.data->'checklist') loop
      if jsonb_typeof(group_value) is distinct from 'object' or group_value='{}'::jsonb then
        raise sqlstate '22023' using message='Grupo de checklist inválido.';
      end if;
      for answer in select value from jsonb_each(group_value) loop
        if jsonb_typeof(answer) is distinct from 'string' or (answer#>>'{}') not in ('Em ordem','Com problema','Não se aplica') then
          raise sqlstate '22023' using message='Resposta de checklist inválida.';
        end if;
      end loop;
    end loop;
  end if;
  for file_value in select * from jsonb_path_query(new.data,'$.**.dados') union all select * from jsonb_path_query(new.data,'$.**.anexoData') loop
    if jsonb_typeof(file_value) is distinct from 'string' then
      raise sqlstate '22023' using message='Anexo inválido.';
    end if;
    filename:=substring(file_value#>>'{}' from 12);
    if not exists(select 1 from storage.objects o where o.bucket_id='book-attachments' and o.name=filename
      and (storage.foldername(o.name))[2]=public.book_hotel_folder(new.hotel)
      and ((storage.foldername(o.name))[1]=auth.uid()::text or public.book_is_admin())) then
      raise sqlstate '22023' using message='Anexo inexistente ou sem acesso neste hotel.';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function public.book_validate_record() from public,anon,authenticated;

-- Migração 12 (corpo de book_can_read_file, renomeada para _v12 na 13): acesso ao condomínio dono da pasta.
create or replace function public.book_can_read_file_v12(filename text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.book_profiles actor where actor.id=auth.uid() and
 public.book_can_hotel(coalesce(public.book_hotel_from_folder(split_part(filename,'/',2)),split_part(filename,'/',2))) and
 (split_part(filename,'/',1)=actor.id::text or exists(
   select 1 from public.book_records r where public.book_can_collection(r.collection) and public.book_can_hotel(r.hotel)
   and (actor.funcao='adm' or r.owner_id=actor.id)
   and exists(select 1 from (
     select v from jsonb_path_query(r.data,'$.**.dados') v
     union all select v from jsonb_path_query(r.data,'$.**.anexoData') v
   ) refs where v=to_jsonb('/api/files/'||filename))
 )));
$$;
revoke all on function public.book_can_read_file_v12(text) from public,anon,authenticated;

-- Migração 13: anexo do feedback na pasta do condomínio do feedback.
create or replace function public.book_save_feedback(feedback_id uuid,expected_version bigint,document jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare previous public.book_feedbacks; a jsonb; filename text;
begin
 if not public.book_can_tab('feedbacks') or not public.book_can_hotel(document->>'hotel') then raise sqlstate '42501' using message='Sem acesso ao feedback.'; end if;
 if feedback_id is null or expected_version is null or expected_version<0 or jsonb_typeof(document) is distinct from 'object' or coalesce(length(trim(document->>'assunto')),0) not between 1 and 120 or document->>'grau' is null or document->>'grau' not in ('Crítico','Razoável','Irrelevante') or document->>'observacoes' is null or length(document->>'observacoes')>8000 or jsonb_typeof(document->'anexos') is distinct from 'array' or jsonb_array_length(document->'anexos')>20 or not exists(select 1 from public.book_apartments where hotel=document->>'hotel' and apartment=document->>'apartamento') then raise sqlstate '22023' using message='Feedback incompleto ou apartamento inválido.'; end if;
 for a in select value from jsonb_array_elements(document->'anexos') loop
  filename:=substr(a->>'dados',12);
  if a->>'nome' is null or length(a->>'nome')>200 or a->>'dados' is null or left(a->>'dados',11)<>'/api/files/' or split_part(filename,'/',2)<>public.book_hotel_folder(document->>'hotel') or not public.book_can_read_file(filename) or not exists(select 1 from storage.objects where bucket_id='book-attachments' and name=filename) then raise sqlstate '42501' using message='Anexo indisponível.'; end if;
 end loop;
 perform pg_advisory_xact_lock(hashtextextended('book-feedback:'||feedback_id::text,0));
 select * into previous from public.book_feedbacks where id=feedback_id for update;
 if previous.id is not null and previous.hotel<>document->>'hotel' then raise sqlstate '22023' using message='O condomínio do feedback não pode ser alterado.'; end if;
 if coalesce(previous.version,0)<>expected_version then raise sqlstate 'PT409' using message='Feedback alterado. Atualize a lista.'; end if;
 insert into public.book_feedbacks(id,owner_id,hotel,data) values(feedback_id,auth.uid(),document->>'hotel',document)
 on conflict(id) do update set data=excluded.data,version=book_feedbacks.version+1,updated_at=now();
 insert into public.book_audit(actor_id,collection,record_id,old_data,new_data) values(auth.uid(),'feedbacks',feedback_id::text,previous.data,document);
end $$;
revoke all on function public.book_save_feedback(uuid,bigint,jsonb) from public,anon;
grant execute on function public.book_save_feedback(uuid,bigint,jsonb) to authenticated;

-- Migração 39: anexo do processo na pasta do condomínio do processo.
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
  choices:=case k when 'canal' then array['Site','Airbnb','Booking','Direta','Outro'] when 'categoria' then array['Operação','Manutenção','Tecnologia','Melhorias','Outro'] when 'origem' then array['Vistoria','Governança','Hóspede','Atendimento','Patrimônio','Proprietário','Comentários','Vistoria pós Check-out','Administração Condomínio','Prevenção','Outro'] when 'tipoPessoa' then array['Pessoa física','Pessoa jurídica'] when 'pets' then array['Não informado','Sim','Não'] when 'cobrar' then array['A avaliar','Sim','Não'] when 'cobranca' then array['Não definida','Cobrando','Pago','Pago pelo AirCover','Assumido pelo hóspede','Negado pelo hóspede','Encerrada'] when 'pagador' then array['A definir','BOOK TESK','Proprietário','Hóspede','Airbnb','Fundo de danos','Governança','Compartilhado'] else null end;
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
  if item->>'nome' is null or length(item->>'nome')>200 or item->>'dados' is null or left(item->>'dados',11)<>'/api/files/' or split_part(substr(item->>'dados',12),'/',2)<>public.book_hotel_folder(site) or not public.book_can_read_file(substr(item->>'dados',12)) or not exists(select 1 from storage.objects where bucket_id='book-attachments' and name=substr(item->>'dados',12)) then raise sqlstate '42501' using message='Anexo indisponível.'; end if;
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
revoke all on function public.book_process_save(uuid,text,bigint,text,text,text,jsonb) from public,anon;
grant execute on function public.book_process_save(uuid,text,bigint,text,text,text,jsonb) to authenticated;

-- Migração 33: o print vale se o condomínio dono da pasta for o do card.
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
  or public.book_hotel_name(coalesce(public.book_hotel_from_folder(split_part(file_ref,'/',5)),split_part(file_ref,'/',5)))<>public.book_hotel_name(r.hotel)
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
revoke all on function public.book_owner_approval_mark(text,bigint,text,text,text) from public,anon;
grant execute on function public.book_owner_approval_mark(text,bigint,text,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
