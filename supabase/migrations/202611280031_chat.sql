-- Chat: evolui as conversas que já existem, sem criar um segundo chat (regras de 28/11/2026).
-- Suporte ao sistema: book_support_tickets, book_support_messages e book_support_reads (migrações 11 e 13).
-- Conversa da equipe: book_team_messages (migração 13).
-- Compatibilidade: nada é removido nem renomeado; colunas novas têm valor padrão e toda mensagem
-- antiga vale como "texto". book_support_send, book_support_read, book_team_send e as leituras
-- feitas hoje pelo servidor e pelo admin continuam com a mesma assinatura e o mesmo resultado.
begin;
do $$ begin if to_regclass('public.book_sectors') is null then raise exception 'Aplique a migração 30 primeiro.'; end if; end $$;

-- Mensagens do suporte: tipo, resposta, anexo, edição e exclusão lógica.
alter table public.book_support_messages
 add column if not exists kind text not null default 'texto' check(kind in ('texto','nota','imagem','video','pdf','planilha','audio','sistema')),
 add column if not exists reply_to uuid references public.book_support_messages(id),
 add column if not exists attachment jsonb check(attachment is null or jsonb_typeof(attachment)='object'),
 add column if not exists edited_at timestamptz,
 add column if not exists deleted_at timestamptz,
 add column if not exists deleted_by uuid references public.book_profiles(id);
alter table public.book_team_messages
 add column if not exists kind text not null default 'texto' check(kind in ('texto','nota','imagem','video','pdf','planilha','audio','sistema')),
 add column if not exists reply_to uuid references public.book_team_messages(id),
 add column if not exists attachment jsonb check(attachment is null or jsonb_typeof(attachment)='object'),
 add column if not exists edited_at timestamptz,
 add column if not exists deleted_at timestamptz,
 add column if not exists deleted_by uuid references public.book_profiles(id);
-- Arquivo só em mensagem de arquivo; mensagem apagada perde o arquivo.
-- O texto continua obrigatório (regra antiga da coluna body): mensagem de arquivo sem legenda
-- grava o nome do arquivo e mensagem apagada grava "Mensagem apagada.", para a tela atual exibir algo coerente.
do $$ begin
 if not exists(select 1 from pg_constraint where conname='book_support_messages_file_kind') then
  alter table public.book_support_messages add constraint book_support_messages_file_kind
   check(case when deleted_at is not null then attachment is null else (kind in ('imagem','video','pdf','planilha','audio'))=(attachment is not null) end);
 end if;
 if not exists(select 1 from pg_constraint where conname='book_team_messages_file_kind') then
  alter table public.book_team_messages add constraint book_team_messages_file_kind
   check(case when deleted_at is not null then attachment is null else (kind in ('imagem','video','pdf','planilha','audio'))=(attachment is not null) end);
 end if;
end $$;
create index if not exists book_support_messages_file on public.book_support_messages((attachment->>'caminho')) where attachment is not null;
create index if not exists book_team_messages_file on public.book_team_messages((attachment->>'caminho')) where attachment is not null;

-- "Chamar alguém" para um chamado de suporte: uma pessoa da equipe ou um setor (migração 30).
create table if not exists public.book_support_participants(
 id bigint generated always as identity primary key,
 ticket_id uuid not null references public.book_support_tickets(id) on delete cascade,
 user_id uuid references public.book_profiles(id) on delete cascade,
 sector_id uuid references public.book_sectors(id),
 added_by uuid not null references public.book_profiles(id),
 added_at timestamptz not null default now(),
 check(num_nonnulls(user_id,sector_id)=1)
);
create unique index if not exists book_support_participant_user on public.book_support_participants(ticket_id,user_id) where user_id is not null;
create unique index if not exists book_support_participant_sector on public.book_support_participants(ticket_id,sector_id) where sector_id is not null;
-- Leitura da conversa da equipe (o suporte já tem book_support_reads): trava a edição depois de lida.
create table if not exists public.book_team_reads(
 user_id uuid primary key references public.book_profiles(id) on delete cascade,
 seen_at timestamptz not null
);
-- Versão anterior de mensagens editadas ou apagadas: nada some de verdade.
create table if not exists public.book_message_audit(
 id bigint generated always as identity primary key,
 source text not null check(source in ('suporte','equipe')),
 message_id uuid not null,thread_id uuid,actor_id uuid not null,
 action text not null check(action in ('editada','apagada')),previous jsonb not null,created_at timestamptz not null default now()
);
alter table public.book_support_participants enable row level security;
alter table public.book_team_reads enable row level security;
alter table public.book_message_audit enable row level security;
revoke all on public.book_support_participants,public.book_team_reads,public.book_message_audit from public,anon,authenticated;
grant select on public.book_support_participants,public.book_team_reads,public.book_message_audit to authenticated;

-- Quem lê o chamado de suporte: dono, mestre e quem foi chamado (pessoa ou membro de setor ativo).
-- Continua exigindo conta da equipe: conta de cliente ou governança nunca entra no suporte.
-- Ser chamado vale também depois de fechado (decisão 7A).
create or replace function public.book_can_support(target uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.book_profiles p join public.book_support_tickets t on t.id=target
 where p.id=auth.uid() and p.funcao='adm' and (t.owner_id=p.id or p.mestre
  or exists(select 1 from public.book_support_participants pp where pp.ticket_id=t.id and (pp.user_id=p.id
   or exists(select 1 from public.book_sector_members m join public.book_sectors s on s.id=m.sector_id
    where m.sector_id=pp.sector_id and m.user_id=p.id and s.archived_at is null)))));
$$;
-- Chamado fechado fica só para leitura até ser reaberto.
create or replace function public.book_support_is_open(target uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.book_support_tickets t where t.id=target and t.status<>'Fechado');
$$;
drop policy if exists book_support_ticket_access on public.book_support_tickets;
create policy book_support_ticket_access on public.book_support_tickets for select to authenticated using(public.book_can_support(id));
-- Nota interna nunca chega a conta que não é da equipe.
drop policy if exists book_support_message_access on public.book_support_messages;
create policy book_support_message_access on public.book_support_messages for select to authenticated using(public.book_can_support(ticket_id) and (kind<>'nota' or public.book_is_admin()));
drop policy if exists book_support_participants_read on public.book_support_participants;
create policy book_support_participants_read on public.book_support_participants for select to authenticated using(public.book_can_support(ticket_id));
drop policy if exists book_team_access on public.book_team_messages;
create policy book_team_access on public.book_team_messages for select to authenticated using(public.book_can_tab('avaliacoes') and (kind<>'nota' or public.book_is_admin()));
drop policy if exists book_own_team_reads on public.book_team_reads;
create policy book_own_team_reads on public.book_team_reads for select to authenticated using(user_id=auth.uid() and public.book_can_tab('avaliacoes'));
drop policy if exists book_message_audit_read on public.book_message_audit;
create policy book_message_audit_read on public.book_message_audit for select to authenticated using(public.book_is_master());

-- Mesmo envio de antes, com uma mudança: quem foi chamado também escreve.
-- Fechado: só o mestre escreve pelo caminho antigo, porque a tela atual do mestre oferece isso.
-- Os caminhos novos (book_support_post, editar, apagar e chamar) recusam para todos.
create or replace function public.book_support_send(ticket_id uuid,subject text,body text,expected_version bigint,new_status text default null)
returns void language plpgsql security definer set search_path='' as $$
declare actor public.book_profiles; previous public.book_support_tickets;
begin
 select * into actor from public.book_profiles where id=auth.uid();
 if actor.funcao is distinct from 'adm' then raise sqlstate '42501' using message='Acesso negado.'; end if;
 if ticket_id is null or expected_version is null or expected_version<0 or body is null or length(body)>4000 or (new_status is not null and (not actor.mestre or new_status not in ('Aberto','Fechado'))) then raise sqlstate '22023' using message='Chamado de suporte inválido.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('book-support:'||ticket_id::text,0));
 select * into previous from public.book_support_tickets where id=ticket_id for update;
 if previous.id is not null and not public.book_can_support(previous.id) then raise sqlstate '42501' using message='Conversa privada.'; end if;
 if coalesce(previous.version,0)<>expected_version then raise sqlstate 'PT409' using message='A conversa mudou. Atualize antes de enviar.'; end if;
 if previous.id is null then
 if coalesce(length(trim(subject)),0) not between 1 and 120 or nullif(trim(body),'') is null then raise sqlstate '22023' using message='Informe assunto e mensagem.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('book-support-owner:'||actor.id::text,0));
 if (select count(*) from public.book_support_tickets where owner_id=actor.id and created_at>now()-interval '1 day')>=20 then raise sqlstate '22023' using message='Limite diário de chamados atingido.'; end if;
 insert into public.book_support_tickets(id,owner_id,owner_name,subject) values(ticket_id,actor.id,actor.nome,trim(subject));
 else
 if previous.status='Fechado' and not actor.mestre then raise sqlstate '22023' using message='Este chamado está fechado. Abra um novo chamado.'; end if;
 update public.book_support_tickets set status=coalesce(new_status,status),version=version+1,updated_at=now() where id=ticket_id;
 end if;
 if nullif(trim(body),'') is not null then
 if (select count(*) from public.book_support_messages m where m.ticket_id=book_support_send.ticket_id)>=1000 then raise sqlstate '22023' using message='Limite de mensagens atingido.'; end if;
 insert into public.book_support_messages(ticket_id,author_id,author_name,master,body) values(ticket_id,actor.id,actor.nome,actor.mestre,trim(body));
 elsif new_status is null then raise sqlstate '22023' using message='Escreva uma mensagem.';
 end if;
end $$;

-- Pasta própria e privada para anexos do chat, até 25 MB. A pasta de anexos dos cards
-- (book-attachments) não serve: exige um condomínio no caminho, aceita só 5 MB e não aceita áudio nem planilha.
-- Caminho: <autor>/<chamado de suporte ou "equipe">/<uuid>. O servidor ainda precisa conferir a assinatura de cada tipo.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('book-chat','book-chat',false,26214400,array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','application/pdf',
 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/csv','audio/webm','audio/ogg','audio/mp4'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
create or replace function public.book_chat_mime_ok(message_kind text,mime text)
returns boolean language sql immutable set search_path='' as $$
 select coalesce(mime=any(case message_kind
  when 'imagem' then array['image/jpeg','image/png','image/webp','image/gif']
  when 'video' then array['video/mp4','video/webm']
  when 'pdf' then array['application/pdf']
  when 'planilha' then array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/csv']
  when 'audio' then array['audio/webm','audio/ogg','audio/mp4'] else array[]::text[] end),false);
$$;
-- Pasta de destino do envio: chamado de suporte aberto em que a pessoa escreve, ou a conversa da equipe.
create or replace function public.book_chat_folder_ok(folder text)
returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if folder='equipe' then return public.book_can_tab('avaliacoes'); end if;
 if folder is null or folder !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' then return false; end if;
 return public.book_can_support(folder::uuid) and public.book_support_is_open(folder::uuid);
end $$;
create or replace function public.book_chat_can_read_file(filename text)
returns boolean language sql stable security definer set search_path='' as $$
 select split_part(filename,'/',1)=auth.uid()::text
  or exists(select 1 from public.book_support_messages m where m.attachment->>'caminho'=filename and m.deleted_at is null
   and public.book_can_support(m.ticket_id) and (m.kind<>'nota' or public.book_is_admin()))
  or exists(select 1 from public.book_team_messages m where m.attachment->>'caminho'=filename and m.deleted_at is null
   and public.book_can_tab('avaliacoes') and (m.kind<>'nota' or public.book_is_admin()));
$$;
create or replace function public.book_chat_file_in_use(filename text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.book_support_messages m where m.attachment->>'caminho'=filename)
  or exists(select 1 from public.book_team_messages m where m.attachment->>'caminho'=filename)
  or exists(select 1 from public.book_message_audit a where a.previous#>>'{attachment,caminho}'=filename);
$$;
drop policy if exists book_chat_upload on storage.objects;
create policy book_chat_upload on storage.objects for insert to authenticated with check(
 bucket_id='book-chat' and (storage.foldername(name))[1]=auth.uid()::text and public.book_chat_folder_ok((storage.foldername(name))[2])
);
drop policy if exists book_chat_files on storage.objects;
create policy book_chat_files on storage.objects for select to authenticated using(bucket_id='book-chat' and public.book_chat_can_read_file(name));
drop policy if exists book_chat_cleanup on storage.objects;
create policy book_chat_cleanup on storage.objects for delete to authenticated using(
 bucket_id='book-chat' and (storage.foldername(name))[1]=auth.uid()::text and not public.book_chat_file_in_use(name)
);
-- Confere o anexo de uma mensagem e devolve só os campos aceitos.
create or replace function public.book_chat_clean_file(message_kind text,file jsonb,folder text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare path text;
begin
 if message_kind not in ('imagem','video','pdf','planilha','audio') then
  if file is not null then raise sqlstate '22023' using message='Use uma mensagem de arquivo para anexar.'; end if;
  return null;
 end if;
 if jsonb_typeof(file) is distinct from 'object' or exists(select 1 from jsonb_object_keys(file) k where k not in ('caminho','nome','tipo','tamanho','duracao')) then raise sqlstate '22023' using message='Anexo inválido.'; end if;
 path:=file->>'caminho';
 if path is null or path !~ '^[a-f0-9-]{36}/[a-z0-9-]{6,36}/[a-f0-9-]{36}$' or split_part(path,'/',1)<>auth.uid()::text or split_part(path,'/',2)<>folder
  or not exists(select 1 from storage.objects o where o.bucket_id='book-chat' and o.name=path) then raise sqlstate '22023' using message='Anexo inexistente ou de outra conversa.'; end if;
 if coalesce(length(file->>'nome'),0) not between 1 and 200 or position('/' in file->>'nome')>0 or not public.book_chat_mime_ok(message_kind,file->>'tipo')
  or jsonb_typeof(file->'tamanho') is distinct from 'number' or (file->>'tamanho')::numeric not between 1 and 26214400 or (file->>'tamanho')::numeric<>trunc((file->>'tamanho')::numeric)
  or (file ? 'duracao' and (message_kind not in ('audio','video') or jsonb_typeof(file->'duracao') is distinct from 'number' or (file->>'duracao')::numeric not between 0 and 3600)) then
  raise sqlstate '22023' using message='Tipo, nome ou tamanho do anexo inválido.'; end if;
 if public.book_chat_file_in_use(path) then raise sqlstate '22023' using message='Anexo já enviado.'; end if;
 return jsonb_build_object('caminho',path,'nome',file->>'nome','tipo',file->>'tipo','tamanho',(file->>'tamanho')::bigint)||case when file ? 'duracao' then jsonb_build_object('duracao',file->'duracao') else '{}'::jsonb end;
end $$;

-- Envio com tipo, resposta e anexo num chamado de suporte que já existe (abrir chamado segue em book_support_send).
create or replace function public.book_support_post(message_id uuid,ticket uuid,message_kind text,message_body text,reply uuid default null,file jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor public.book_profiles; m public.book_support_messages; parent public.book_support_messages; clean_body text; clean_file jsonb;
begin
 if message_id is null or ticket is null or message_kind is null or message_kind not in ('texto','nota','imagem','video','pdf','planilha','audio') then raise sqlstate '22023' using message='Mensagem inválida.'; end if;
 select * into actor from public.book_profiles where id=auth.uid();
 if not public.book_can_support(ticket) then raise sqlstate '42501' using message='Conversa privada.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('book-support:'||ticket::text,0));
 if not public.book_support_is_open(ticket) then raise sqlstate '42501' using message='Chamado fechado: reabra para escrever.'; end if;
 if message_kind='nota' and not public.book_is_admin() then raise sqlstate '42501' using message='Somente a equipe escreve nota interna.'; end if;
 -- Reenvio da mesma mensagem (rede instável) devolve a gravada, sem duplicar.
 select * into m from public.book_support_messages where id=message_id;
 if m.id is not null then
  if m.author_id<>actor.id or m.ticket_id<>ticket then raise sqlstate 'PT409' using message='Identificador de mensagem já usado.'; end if;
  return to_jsonb(m);
 end if;
 clean_body:=btrim(coalesce(message_body,''));
 if length(clean_body)>4000 or (message_kind in ('texto','nota') and clean_body='') then raise sqlstate '22023' using message='Escreva a mensagem (até 4000 caracteres).'; end if;
 if reply is not null then
  select * into parent from public.book_support_messages where id=reply and ticket_id=ticket;
  if parent.id is null or (parent.kind='nota' and not public.book_is_admin()) then raise sqlstate '22023' using message='Mensagem respondida inválida.'; end if;
 end if;
 clean_file:=public.book_chat_clean_file(message_kind,file,ticket::text);
 if (select count(*) from public.book_support_messages x where x.ticket_id=ticket)>=1000 then raise sqlstate '22023' using message='Limite de mensagens atingido.'; end if;
 insert into public.book_support_messages(id,ticket_id,author_id,author_name,master,body,kind,reply_to,attachment)
 values(message_id,ticket,actor.id,actor.nome,actor.mestre,coalesce(nullif(clean_body,''),clean_file->>'nome'),message_kind,reply,clean_file) returning * into m;
 update public.book_support_tickets set version=version+1,updated_at=now() where id=ticket;
 return to_jsonb(m);
end $$;

-- Editar: só o autor, só texto ou nota, até 1 minuto após o envio e se nenhum destinatário leu.
-- A regra fica aqui; a tela apenas esconde o botão, sem contador.
create or replace function public.book_support_edit(target uuid,new_body text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.book_support_messages; clean_body text;
begin
 select * into m from public.book_support_messages where id=target;
 if m.id is null or not public.book_can_support(m.ticket_id) then raise sqlstate '42501' using message='Mensagem indisponível.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('book-support:'||m.ticket_id::text,0));
 select * into m from public.book_support_messages where id=target for update;
 if m.author_id<>auth.uid() or m.kind not in ('texto','nota') or m.deleted_at is not null then raise sqlstate '42501' using message='Somente o autor edita a própria mensagem de texto.'; end if;
 if not public.book_support_is_open(m.ticket_id) then raise sqlstate '42501' using message='Chamado fechado: reabra para escrever.'; end if;
 if now()-m.created_at>interval '1 minute' then raise sqlstate '42501' using message='Prazo de edição encerrado.'; end if;
 if exists(select 1 from public.book_support_reads r where r.ticket_id=m.ticket_id and r.user_id<>m.author_id and r.seen_at>=m.created_at) then raise sqlstate '42501' using message='Mensagem já lida: não pode mais ser editada.'; end if;
 clean_body:=btrim(coalesce(new_body,''));
 if clean_body='' or length(clean_body)>4000 then raise sqlstate '22023' using message='Escreva a mensagem (até 4000 caracteres).'; end if;
 if clean_body=m.body then return to_jsonb(m); end if;
 insert into public.book_message_audit(source,message_id,thread_id,actor_id,action,previous) values('suporte',m.id,m.ticket_id,auth.uid(),'editada',to_jsonb(m));
 update public.book_support_messages set body=clean_body,edited_at=now() where id=m.id returning * into m;
 return to_jsonb(m);
end $$;

-- Apagar é lógico: a linha fica, com "Mensagem apagada." e sem arquivo; a versão anterior vai para a auditoria.
create or replace function public.book_support_delete(target uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.book_support_messages;
begin
 select * into m from public.book_support_messages where id=target;
 if m.id is null or not public.book_can_support(m.ticket_id) then raise sqlstate '42501' using message='Mensagem indisponível.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('book-support:'||m.ticket_id::text,0));
 select * into m from public.book_support_messages where id=target for update;
 if m.author_id<>auth.uid() or m.kind='sistema' then raise sqlstate '42501' using message='Somente o autor apaga a própria mensagem.'; end if;
 if not public.book_support_is_open(m.ticket_id) then raise sqlstate '42501' using message='Chamado fechado: reabra para escrever.'; end if;
 if m.deleted_at is not null then return to_jsonb(m); end if;
 insert into public.book_message_audit(source,message_id,thread_id,actor_id,action,previous) values('suporte',m.id,m.ticket_id,auth.uid(),'apagada',to_jsonb(m));
 update public.book_support_messages set body='Mensagem apagada.',attachment=null,deleted_at=now(),deleted_by=auth.uid() where id=m.id returning * into m;
 return to_jsonb(m);
end $$;

-- "Chamar alguém": uma pessoa da equipe ou um setor. Conta de cliente e setor de governança
-- não são chamados, porque o suporte é só da equipe.
create or replace function public.book_support_invite(ticket uuid,target_user uuid default null,target_sector uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor public.book_profiles; p public.book_profiles; s public.book_sectors; label text; inserted integer;
begin
 if num_nonnulls(target_user,target_sector)<>1 or ticket is null then raise sqlstate '22023' using message='Escolha uma pessoa ou um setor.'; end if;
 select * into actor from public.book_profiles where id=auth.uid();
 if not public.book_can_support(ticket) then raise sqlstate '42501' using message='Somente quem participa chama alguém para a conversa.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('book-support:'||ticket::text,0));
 if not public.book_support_is_open(ticket) then raise sqlstate '42501' using message='Chamado fechado: reabra para escrever.'; end if;
 if target_user is not null then
  select * into p from public.book_profiles where id=target_user;
  if p.id is null or p.funcao<>'adm' then raise sqlstate '22023' using message='Chame uma pessoa da equipe.'; end if;
  insert into public.book_support_participants(ticket_id,user_id,added_by) values(ticket,p.id,actor.id) on conflict do nothing;
  label:=p.nome;
 else
  select * into s from public.book_sectors where id=target_sector;
  if s.id is null or s.archived_at is not null or s.kind='governanca' then raise sqlstate '22023' using message='Setor indisponível.'; end if;
  insert into public.book_support_participants(ticket_id,sector_id,added_by) values(ticket,s.id,actor.id) on conflict do nothing;
  label:='setor '||s.name;
 end if;
 get diagnostics inserted=row_count;
 if inserted>0 then
  if (select count(*) from public.book_support_messages x where x.ticket_id=ticket)>=1000 then raise sqlstate '22023' using message='Limite de mensagens atingido.'; end if;
  insert into public.book_support_messages(ticket_id,author_id,author_name,master,body,kind)
  values(ticket,actor.id,actor.nome,actor.mestre,actor.nome||' chamou '||label||' para a conversa.','sistema');
  update public.book_support_tickets set version=version+1,updated_at=now() where id=ticket;
 end if;
 return jsonb_build_object('ticket',ticket,'user',target_user,'sector',target_sector,'added',inserted>0);
end $$;

-- Conversa da equipe: mesmo envio com tipo, resposta e anexo (book_team_send continua igual).
create or replace function public.book_team_post(message_id uuid,message_kind text,message_body text,reply uuid default null,file jsonb default null,target_user uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor public.book_profiles; target public.book_profiles; m public.book_team_messages; parent public.book_team_messages; clean_body text; clean_file jsonb;
begin
 if not public.book_can_tab('avaliacoes') then raise sqlstate '42501' using message='Sem acesso às avaliações.'; end if;
 if message_id is null or message_kind is null or message_kind not in ('texto','nota','imagem','video','pdf','planilha','audio') then raise sqlstate '22023' using message='Mensagem inválida.'; end if;
 select * into actor from public.book_profiles where id=auth.uid();
 select * into target from public.book_profiles where id=target_user and funcao='adm';
 if target_user is not null and target.id is null then raise sqlstate '22023' using message='Funcionário inválido.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('book-team:'||actor.id::text,0));
 select * into m from public.book_team_messages where id=message_id;
 if m.id is not null then
  if m.author_id<>actor.id then raise sqlstate 'PT409' using message='Identificador de mensagem já usado.'; end if;
  return to_jsonb(m);
 end if;
 clean_body:=btrim(coalesce(message_body,''));
 if length(clean_body)>2000 or (message_kind in ('texto','nota') and clean_body='') then raise sqlstate '22023' using message='Escreva a mensagem (até 2000 caracteres).'; end if;
 if reply is not null then
  select * into parent from public.book_team_messages where id=reply;
  if parent.id is null then raise sqlstate '22023' using message='Mensagem respondida inválida.'; end if;
 end if;
 clean_file:=public.book_chat_clean_file(message_kind,file,'equipe');
 if (select count(*) from public.book_team_messages where author_id=actor.id and created_at>now()-interval '1 minute')>=20 then raise sqlstate '22023' using message='Aguarde antes de comentar novamente.'; end if;
 insert into public.book_team_messages(id,author_id,author_name,target_id,target_name,body,kind,reply_to,attachment)
 values(message_id,actor.id,actor.nome,target.id,target.nome,coalesce(nullif(clean_body,''),clean_file->>'nome'),message_kind,reply,clean_file) returning * into m;
 return to_jsonb(m);
end $$;
create or replace function public.book_team_read(seen_at timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare maximum timestamptz;
begin
 if not public.book_can_tab('avaliacoes') then raise sqlstate '42501' using message='Sem acesso às avaliações.'; end if;
 select max(created_at) into maximum from public.book_team_messages where created_at<=book_team_read.seen_at;
 if maximum is not null then
  insert into public.book_team_reads(user_id,seen_at) values(auth.uid(),maximum)
  on conflict(user_id) do update set seen_at=greatest(book_team_reads.seen_at,excluded.seen_at);
 end if;
end $$;
create or replace function public.book_team_edit(target uuid,new_body text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.book_team_messages; clean_body text;
begin
 if not public.book_can_tab('avaliacoes') then raise sqlstate '42501' using message='Sem acesso às avaliações.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('book-team:'||auth.uid()::text,0));
 select * into m from public.book_team_messages where id=target for update;
 if m.id is null or m.author_id<>auth.uid() or m.kind not in ('texto','nota') or m.deleted_at is not null then raise sqlstate '42501' using message='Somente o autor edita a própria mensagem de texto.'; end if;
 if now()-m.created_at>interval '1 minute' then raise sqlstate '42501' using message='Prazo de edição encerrado.'; end if;
 if exists(select 1 from public.book_team_reads r where r.user_id<>m.author_id and r.seen_at>=m.created_at) then raise sqlstate '42501' using message='Mensagem já lida: não pode mais ser editada.'; end if;
 clean_body:=btrim(coalesce(new_body,''));
 if clean_body='' or length(clean_body)>2000 then raise sqlstate '22023' using message='Escreva a mensagem (até 2000 caracteres).'; end if;
 if clean_body=m.body then return to_jsonb(m); end if;
 insert into public.book_message_audit(source,message_id,actor_id,action,previous) values('equipe',m.id,auth.uid(),'editada',to_jsonb(m));
 update public.book_team_messages set body=clean_body,edited_at=now() where id=m.id returning * into m;
 return to_jsonb(m);
end $$;
create or replace function public.book_team_delete(target uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.book_team_messages;
begin
 if not public.book_can_tab('avaliacoes') then raise sqlstate '42501' using message='Sem acesso às avaliações.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('book-team:'||auth.uid()::text,0));
 select * into m from public.book_team_messages where id=target for update;
 if m.id is null or m.author_id<>auth.uid() or m.kind='sistema' then raise sqlstate '42501' using message='Somente o autor apaga a própria mensagem.'; end if;
 if m.deleted_at is not null then return to_jsonb(m); end if;
 insert into public.book_message_audit(source,message_id,actor_id,action,previous) values('equipe',m.id,auth.uid(),'apagada',to_jsonb(m));
 update public.book_team_messages set body='Mensagem apagada.',attachment=null,deleted_at=now(),deleted_by=auth.uid() where id=m.id returning * into m;
 return to_jsonb(m);
end $$;

revoke all on function public.book_can_support(uuid),public.book_support_is_open(uuid),public.book_support_send(uuid,text,text,bigint,text),public.book_chat_mime_ok(text,text),public.book_chat_folder_ok(text),
 public.book_chat_can_read_file(text),public.book_chat_file_in_use(text),public.book_chat_clean_file(text,jsonb,text),public.book_support_post(uuid,uuid,text,text,uuid,jsonb),public.book_support_edit(uuid,text),
 public.book_support_delete(uuid),public.book_support_invite(uuid,uuid,uuid),public.book_team_post(uuid,text,text,uuid,jsonb,uuid),public.book_team_read(timestamptz),public.book_team_edit(uuid,text),public.book_team_delete(uuid) from public,anon;
-- O conferidor interno de anexos não é chamado direto.
revoke all on function public.book_chat_clean_file(text,jsonb,text) from authenticated;
grant execute on function public.book_can_support(uuid),public.book_support_is_open(uuid),public.book_support_send(uuid,text,text,bigint,text),public.book_chat_mime_ok(text,text),public.book_chat_folder_ok(text),
 public.book_chat_can_read_file(text),public.book_chat_file_in_use(text),public.book_support_post(uuid,uuid,text,text,uuid,jsonb),public.book_support_edit(uuid,text),
 public.book_support_delete(uuid),public.book_support_invite(uuid,uuid,uuid),public.book_team_post(uuid,text,text,uuid,jsonb,uuid),public.book_team_read(timestamptz),public.book_team_edit(uuid,text),public.book_team_delete(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
