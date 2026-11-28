-- Chat dos chamados (cliente ou governança com a equipe) nas mesmas tabelas e funções do chat
-- da migração 31, sem um terceiro modelo: cada conversa é um book_support_tickets ligado a um
-- chamado (book_records, coleção "chamados"). O suporte do sistema (sem chamado) continua igual.
-- Regras: cliente e governança veem só as conversas dos chamados que abriram; nota interna e
-- aviso de sistema nunca chegam a eles; editar até 1 minuto e só se ninguém leu; apagar é lógico
-- com auditoria; chamado fechado ninguém escreve e quem foi chamado continua lendo; só a equipe
-- chama pessoa ou setor.
-- Dados antigos: public.book_migrate_ticket_chats() copia a lista JSON "conversasSuporte" para as
-- tabelas (idempotente). Ela NÃO roda nesta migração: o dono do banco roda no SQL editor. Depois
-- que ela roda, a lista antiga não aceita mais mensagem nova.
begin;
do $$ begin
 if to_regprocedure('public.book_support_post(uuid,uuid,text,text,uuid,jsonb)') is null or to_regclass('public.book_owner_approvals') is null then
  raise exception 'Aplique as migrações 30 a 34 primeiro.'; end if;
end $$;

-- Conversa ligada a um chamado. Uma por chamado. O status da conversa segue o do chamado.
alter table public.book_support_tickets
 add column if not exists chamado_collection text check(chamado_collection='chamados'),
 add column if not exists chamado_id text,
 add column if not exists team_seen_at timestamptz;
do $$ begin
 if not exists(select 1 from pg_constraint where conname='book_support_tickets_chamado') then
  alter table public.book_support_tickets add constraint book_support_tickets_chamado check((chamado_collection is null)=(chamado_id is null));
 end if;
 if not exists(select 1 from pg_constraint where conname='book_support_tickets_chamado_fk') then
  alter table public.book_support_tickets add constraint book_support_tickets_chamado_fk foreign key(chamado_collection,chamado_id) references public.book_records(collection,id);
 end if;
end $$;
create unique index if not exists book_support_ticket_chamado on public.book_support_tickets(chamado_id) where chamado_id is not null;
-- Quem escreveu: equipe ou cliente (governança é conta de cliente). Vem do perfil, nunca da tela.
alter table public.book_support_messages add column if not exists author_role text not null default 'equipe' check(author_role in ('equipe','cliente'));
create or replace function public.book_support_author_role()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 -- A migração dos dados antigos roda sem usuário logado e informa o papel do histórico.
 if auth.uid() is not null then
  new.author_role:=case when exists(select 1 from public.book_profiles p where p.id=new.author_id and p.funcao='cliente') then 'cliente' else 'equipe' end;
 end if;
 return new;
end $$;
revoke all on function public.book_support_author_role() from public,anon,authenticated;
drop trigger if exists book_support_author_role on public.book_support_messages;
create trigger book_support_author_role before insert on public.book_support_messages for each row execute function public.book_support_author_role();

-- Quem participa. Suporte do sistema: igual à 31. Chat de chamado: o cliente que abriu o chamado
-- (com acesso ao condomínio), a equipe com a aba Chat no condomínio, o mestre e quem foi chamado.
create or replace function public.book_can_support(target uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.book_profiles p join public.book_support_tickets t on t.id=target
 left join public.book_records r on r.collection=t.chamado_collection and r.id=t.chamado_id
 where p.id=auth.uid() and (
  (p.funcao='adm' and (
   (t.chamado_id is null and (t.owner_id=p.id or p.mestre))
   or (t.chamado_id is not null and (p.mestre or (public.book_can_tab('chat') and public.book_can_hotel(r.hotel))))
   or exists(select 1 from public.book_support_participants pp where pp.ticket_id=t.id and (pp.user_id=p.id
    or exists(select 1 from public.book_sector_members m join public.book_sectors s on s.id=m.sector_id
     where m.sector_id=pp.sector_id and m.user_id=p.id and s.archived_at is null)))))
  or (p.funcao='cliente' and t.chamado_id is not null and r.owner_id=p.id and public.book_can_hotel(r.hotel))));
$$;
-- Chamado fechado (no próprio chamado) deixa a conversa só para leitura.
create or replace function public.book_support_is_open(target uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.book_support_tickets t left join public.book_records r on r.collection=t.chamado_collection and r.id=t.chamado_id
  where t.id=target and case when t.chamado_id is null then t.status<>'Fechado' else coalesce(r.data->>'status','')<>'Fechado' end);
$$;
-- Nota interna e aviso de sistema ("fulano chamou...") ficam só com a equipe.
drop policy if exists book_support_message_access on public.book_support_messages;
create policy book_support_message_access on public.book_support_messages for select to authenticated using(public.book_can_support(ticket_id) and (kind not in ('nota','sistema') or public.book_is_admin()));
drop policy if exists book_support_participants_read on public.book_support_participants;
create policy book_support_participants_read on public.book_support_participants for select to authenticated using(public.book_is_admin() and public.book_can_support(ticket_id));
-- Cada conta lê a própria leitura (o cliente precisa dela para o aviso de mensagem nova).
drop policy if exists book_own_support_reads on public.book_support_reads;
create policy book_own_support_reads on public.book_support_reads for select to authenticated using(user_id=auth.uid());

-- Envio antigo do suporte: igual à 31, mas não serve para chat de chamado (que tem nota e anexo).
create or replace function public.book_support_send(ticket_id uuid,subject text,body text,expected_version bigint,new_status text default null)
returns void language plpgsql security definer set search_path='' as $$
declare actor public.book_profiles; previous public.book_support_tickets;
begin
 select * into actor from public.book_profiles where id=auth.uid();
 if actor.funcao is distinct from 'adm' then raise sqlstate '42501' using message='Acesso negado.'; end if;
 if ticket_id is null or expected_version is null or expected_version<0 or body is null or length(body)>4000 or (new_status is not null and (not actor.mestre or new_status not in ('Aberto','Fechado'))) then raise sqlstate '22023' using message='Chamado de suporte inválido.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('book-support:'||ticket_id::text,0));
 select * into previous from public.book_support_tickets where id=ticket_id for update;
 if previous.chamado_id is not null then raise sqlstate '42501' using message='Use o chat do chamado.'; end if;
 if previous.id is not null and not public.book_can_support(previous.id) then raise sqlstate '42501' using message='Conversa privada.'; end if;
 if coalesce(previous.version,0)<>expected_version then raise sqlstate 'PT409' using message='A conversa mudou. Atualize antes de enviar.'; end if;
 if previous.id is null then
 if coalesce(length(trim(subject)),0) not between 1 and 120 or nullif(trim(body),'') is null then raise sqlstate '22023' using message='Informe assunto e mensagem.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('book-support-owner:'||actor.id::text,0));
 if (select count(*) from public.book_support_tickets where owner_id=actor.id and chamado_id is null and created_at>now()-interval '1 day')>=20 then raise sqlstate '22023' using message='Limite diário de chamados atingido.'; end if;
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

-- Leitura: igual à 13; no chat de chamado, a leitura de qualquer pessoa da equipe vale para a
-- equipe toda (era o "lidoAdmin" da lista antiga).
create or replace function public.book_support_read(target_ticket uuid,seen_at timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare maximum timestamptz;
begin
 if not public.book_can_support(target_ticket) then raise sqlstate '42501' using message='Conversa privada.'; end if;
 select max(m.created_at) into maximum from public.book_support_messages m where m.ticket_id=target_ticket and m.created_at<=book_support_read.seen_at;
 if maximum is not null then
 insert into public.book_support_reads(user_id,ticket_id,seen_at) values(auth.uid(),target_ticket,maximum)
 on conflict(user_id,ticket_id) do update set seen_at=greatest(book_support_reads.seen_at,excluded.seen_at);
 if public.book_is_admin() then
  update public.book_support_tickets t set team_seen_at=greatest(coalesce(t.team_seen_at,maximum),maximum) where t.id=target_ticket and t.chamado_id is not null;
 end if;
 end if;
end $$;

-- "Chamar alguém": igual à 31, mas só a equipe chama (cliente e governança não chamam ninguém).
create or replace function public.book_support_invite(ticket uuid,target_user uuid default null,target_sector uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor public.book_profiles; p public.book_profiles; s public.book_sectors; label text; inserted integer;
begin
 if num_nonnulls(target_user,target_sector)<>1 or ticket is null then raise sqlstate '22023' using message='Escolha uma pessoa ou um setor.'; end if;
 select * into actor from public.book_profiles where id=auth.uid();
 if not public.book_is_admin() or not public.book_can_support(ticket) then raise sqlstate '42501' using message='Somente quem participa chama alguém para a conversa.'; end if;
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

-- Resumo do suporte do mestre: só o suporte do sistema, como antes.
create or replace function public.book_support_summary()
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
 if not public.book_is_master() then raise sqlstate '42501' using message='Somente o mestre.'; end if;
 return (select jsonb_build_object('total',count(*),'open',count(*) filter(where status='Aberto'),'closed',count(*) filter(where status='Fechado')) from public.book_support_tickets where chamado_id is null);
end $$;

-- Marca de que os dados antigos já foram copiados. Sem acesso pela aplicação.
create table if not exists public.book_chat_migration(
 id boolean primary key default true check(id),
 migrated_at timestamptz not null default now(),
 runs integer not null default 1,
 report jsonb not null
);
alter table public.book_chat_migration enable row level security;
revoke all on public.book_chat_migration from public,anon,authenticated;
create or replace function public.book_chat_migrated()
returns boolean language sql stable security definer set search_path='' as $$ select exists(select 1 from public.book_chat_migration); $$;

-- Avisos: "chat" passa a contar as tabelas. Enquanto os dados antigos não forem copiados, a
-- lista antiga continua contando, para a tela atual não perder aviso durante a troca.
create or replace function public.book_notifications()
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb; staff boolean:=public.book_is_admin(); migrated boolean:=public.book_chat_migrated();
begin
 if not exists(select 1 from public.book_profiles where id=auth.uid()) then raise sqlstate '42501' using message='Perfil não autorizado.'; end if;
 with chat as (
 select m.id::text id,m.body,to_char(m.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US') sort,t.chamado_id ticket from public.book_support_messages m join public.book_support_tickets t on t.id=m.ticket_id
 left join public.book_support_reads seen on seen.ticket_id=t.id and seen.user_id=auth.uid()
 where t.chamado_id is not null and m.deleted_at is null and m.kind not in ('nota','sistema') and
 ((staff and m.author_role='cliente' and m.created_at>coalesce(t.team_seen_at,'-infinity'::timestamptz))
 or (not staff and m.author_role='equipe' and m.created_at>coalesce(seen.seen_at,'-infinity'::timestamptz)))
 union all
 select r.id||':'||(m->>'id'),m->>'texto',m->>'criadaEm',r.id from public.book_records r cross join lateral jsonb_array_elements(coalesce(r.data->'mensagens','[]')) m
 where not migrated and r.collection='conversasSuporte' and
 ((staff and m->>'autorTipo'='cliente' and coalesce((m->>'lidoAdmin')::boolean,false)=false)
 or (not staff and m->>'autorTipo'='admin' and coalesce((m->>'lidoCliente')::boolean,false)=false))
 ), support as (
 select m.id,m.body,m.created_at,t.subject,t.id ticket from public.book_support_messages m join public.book_support_tickets t on t.id=m.ticket_id
 left join public.book_support_reads seen on seen.ticket_id=t.id and seen.user_id=auth.uid()
 where t.chamado_id is null and m.author_id<>auth.uid() and m.created_at>coalesce(seen.seen_at,'-infinity'::timestamptz)
 ) select jsonb_build_object(
 'chat',jsonb_build_object('count',(select count(*) from chat),'latest',(select jsonb_build_object('id',id,'body',body,'ticket',ticket) from chat order by sort desc,id desc limit 1)),
 'support',jsonb_build_object('count',(select count(*) from support),'latest',(select jsonb_build_object('id',id,'body',subject||': '||body,'ticket',ticket) from support order by created_at desc,id desc limit 1))
 ) into result;
 return result;
end $$;

-- Conversa do chamado: devolve a existente ou cria no primeiro envio (como a lista antiga).
create or replace function public.book_ticket_thread(chamado text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor public.book_profiles; r public.book_records; t public.book_support_tickets;
begin
 select * into actor from public.book_profiles where id=auth.uid();
 if actor.id is null then raise sqlstate '42501' using message='Perfil não autorizado.'; end if;
 if chamado is null or chamado !~ '^[0-9]{1,16}$' then raise sqlstate '22023' using message='Chamado inválido.'; end if;
 select * into t from public.book_support_tickets where chamado_id=chamado;
 if t.id is not null then
  if not public.book_can_support(t.id) then raise sqlstate '42501' using message='Conversa não autorizada.'; end if;
  return to_jsonb(t);
 end if;
 select * into r from public.book_records where collection='chamados' and id=chamado;
 if r.id is null or not ((actor.funcao='cliente' and r.owner_id=actor.id and public.book_can_hotel(r.hotel))
  or (actor.funcao='adm' and (actor.mestre or (public.book_can_tab('chat') and public.book_can_hotel(r.hotel))))) then
  raise sqlstate '42501' using message='Conversa não autorizada.'; end if;
 if coalesce(r.data->>'status','')='Fechado' then raise sqlstate '42501' using message='Chamado fechado: reabra para escrever.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('book-ticket-chat:'||chamado,0));
 select * into t from public.book_support_tickets where chamado_id=chamado;
 if t.id is null then
  insert into public.book_support_tickets(owner_id,owner_name,subject,chamado_collection,chamado_id)
  values(r.owner_id,coalesce(nullif(btrim(r.data->>'criadaPor'),''),(select p.nome from public.book_profiles p where p.id=r.owner_id)),
   left(coalesce(nullif(btrim(r.data->>'assunto'),''),'Chamado #'||r.id),120),'chamados',r.id) returning * into t;
 end if;
 return to_jsonb(t);
end $$;
-- Envio no chat do chamado: mesmas regras do book_support_post (tipo, nota, resposta, anexo, fechado).
create or replace function public.book_ticket_post(message_id uuid,chamado text,message_kind text,message_body text,reply uuid default null,file jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare t jsonb;
begin
 t:=public.book_ticket_thread(chamado);
 return public.book_support_post(message_id,(t->>'id')::uuid,message_kind,message_body,reply,file);
end $$;
create or replace function public.book_ticket_read(chamado text,seen_at timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare t public.book_support_tickets;
begin
 if chamado is null or seen_at is null then raise sqlstate '22023' using message='Leitura inválida.'; end if;
 select * into t from public.book_support_tickets where chamado_id=chamado;
 if t.id is null then return; end if;
 perform public.book_support_read(t.id,seen_at);
end $$;
-- Lista para as telas: as conversas que a pessoa pode ler, já sem nota e aviso de sistema para
-- cliente. Campos com os nomes da lista antiga, para a tela atual continuar igual.
create or replace function public.book_ticket_chats(page_size integer default 100)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare staff boolean:=public.book_is_admin();
begin
 if not exists(select 1 from public.book_profiles where id=auth.uid()) then raise sqlstate '42501' using message='Perfil não autorizado.'; end if;
 if page_size is null or page_size not between 1 and 200 then raise sqlstate '22023' using message='Página inválida.'; end if;
 return coalesce((select jsonb_agg(x.c order by x.updated_at desc,x.id desc) from (
  select t.id,t.updated_at,jsonb_build_object(
   'id',t.id,'chamadoId',t.chamado_id,'assunto',r.data->>'assunto',
   'clienteNome',coalesce(r.data->>'criadaPor',t.owner_name),'clienteLogin',r.data->>'criadaPorLogin',
   'fechado',coalesce(r.data->>'status','')='Fechado','atualizadaEm',t.updated_at,
   'mensagens',coalesce((select jsonb_agg(jsonb_build_object(
     'id',m.id,'autorTipo',case m.author_role when 'cliente' then 'cliente' else 'admin' end,'autorNome',m.author_name,
     'minha',m.author_id=auth.uid(),'tipo',m.kind,'texto',m.body,'criadaEm',m.created_at,'editadaEm',m.edited_at,'apagada',m.deleted_at is not null,
     'respostaA',case when staff or not exists(select 1 from public.book_support_messages p where p.id=m.reply_to and p.kind in ('nota','sistema')) then m.reply_to end,
     'lidoAdmin',m.author_role='equipe' or m.created_at<=coalesce(t.team_seen_at,'-infinity'::timestamptz),
     'lidoCliente',m.author_role='cliente' or m.created_at<=coalesce(owner_read.seen_at,'-infinity'::timestamptz)) order by m.created_at,m.id)
    from public.book_support_messages m where m.ticket_id=t.id and (staff or m.kind not in ('nota','sistema'))),'[]'::jsonb)) c
  from public.book_support_tickets t join public.book_records r on r.collection=t.chamado_collection and r.id=t.chamado_id
  left join public.book_support_reads owner_read on owner_read.ticket_id=t.id and owner_read.user_id=t.owner_id
  where t.chamado_id is not null and public.book_can_support(t.id)
  order by t.updated_at desc,t.id desc limit page_size) x),'[]'::jsonb);
end $$;

-- Cópia da lista antiga para as tabelas. Idempotente: o id de cada mensagem nasce do registro e
-- da posição, e rodar de novo só acrescenta o que entrou depois. Quem escreveu: cliente = dono do
-- chamado; equipe = quem gravou a mensagem segundo a auditoria (book_audit) ou, sem auditoria, o
-- único perfil da equipe com aquele nome. Sem autor certo, a mensagem fica em "pendentes" (a lista
-- antiga continua guardada) e nada é inventado.
create or replace function public.book_migrate_ticket_chats()
returns jsonb language plpgsql security definer set search_path='' as $$
declare conv public.book_records; r public.book_records; t public.book_support_tickets; msg jsonb; n integer; author uuid; author_master boolean;
 created timestamptz; inserted integer; team_seen timestamptz; owner_seen timestamptz; newest timestamptz; oldest timestamptz;
 threads integer:=0; messages integer:=0; existing integer:=0; pending jsonb:='[]'::jsonb; result jsonb;
begin
 if auth.uid() is not null then raise sqlstate '42501' using message='Somente o dono do banco roda a migração do chat.'; end if;
 perform pg_advisory_xact_lock(72491035);
 for conv in select * from public.book_records where collection='conversasSuporte' order by id loop
  select * into r from public.book_records where collection='chamados' and id=conv.data->>'chamadoId';
  if r.id is null or r.owner_id is null then
   pending:=pending||jsonb_build_object('conversa',conv.id,'motivo','Chamado inexistente');
   continue;
  end if;
  team_seen:=null; owner_seen:=null; newest:=null; oldest:=null;
  -- Primeiro as datas, para a conversa nascer com a data da primeira mensagem.
  for msg in select value from jsonb_array_elements(coalesce(conv.data->'mensagens','[]')) loop
   begin created:=(msg->>'criadaEm')::timestamptz; exception when others then created:=null; end;
   oldest:=least(oldest,created); newest:=greatest(newest,created);
  end loop;
  select * into t from public.book_support_tickets where chamado_id=r.id;
  if t.id is null then
   insert into public.book_support_tickets(owner_id,owner_name,subject,chamado_collection,chamado_id,created_at,updated_at)
   values(r.owner_id,coalesce(nullif(btrim(r.data->>'criadaPor'),''),nullif(btrim(conv.data->>'clienteNome'),''),(select p.nome from public.book_profiles p where p.id=r.owner_id)),
    left(coalesce(nullif(btrim(r.data->>'assunto'),''),'Chamado #'||r.id),120),'chamados',r.id,coalesce(oldest,conv.updated_at),coalesce(newest,conv.updated_at))
   returning * into t;
   threads:=threads+1;
  end if;
  n:=0;
  for msg in select value from jsonb_array_elements(coalesce(conv.data->'mensagens','[]')) loop
   n:=n+1;
   begin created:=(msg->>'criadaEm')::timestamptz; exception when others then created:=null; end;
   author:=null;
   if msg->>'autorTipo'='cliente' then author:=r.owner_id;
   elsif msg->>'autorTipo'='admin' then
    select a.actor_id into author from public.book_audit a join public.book_profiles p on p.id=a.actor_id and p.funcao='adm'
     where a.collection='conversasSuporte' and a.record_id=conv.id and a.new_data->'mensagens' @> jsonb_build_array(jsonb_build_object('id',msg->'id'))
     order by a.id limit 1;
    if author is null and (select count(*) from public.book_profiles p where p.funcao='adm' and p.nome=msg->>'autorNome')=1 then
     select p.id into author from public.book_profiles p where p.funcao='adm' and p.nome=msg->>'autorNome';
    end if;
   end if;
   if author is null or created is null or nullif(btrim(msg->>'texto'),'') is null then
    pending:=pending||jsonb_build_object('conversa',conv.id,'mensagem',msg->'id','motivo',case when created is null then 'Data inválida' when author is null then 'Autor não identificado' else 'Mensagem vazia' end);
    continue;
   end if;
   select p.mestre into author_master from public.book_profiles p where p.id=author;
   insert into public.book_support_messages(id,ticket_id,author_id,author_name,master,body,kind,author_role,created_at)
   values(md5('conversasSuporte:'||conv.id||':'||n||':'||coalesce(msg->>'id',''))::uuid,t.id,author,
    coalesce(nullif(btrim(msg->>'autorNome'),''),(select p.nome from public.book_profiles p where p.id=author)),coalesce(author_master,false),
    left(btrim(msg->>'texto'),4000),'texto',case when msg->>'autorTipo'='cliente' then 'cliente' else 'equipe' end,created)
   on conflict(id) do nothing;
   get diagnostics inserted=row_count;
   messages:=messages+inserted; existing:=existing+1-inserted;
   if msg->>'autorTipo'='cliente' and coalesce((msg->>'lidoAdmin')::boolean,false) then team_seen:=greatest(team_seen,created); end if;
   if msg->>'autorTipo'='admin' and coalesce((msg->>'lidoCliente')::boolean,false) then owner_seen:=greatest(owner_seen,created); end if;
  end loop;
  update public.book_support_tickets s set team_seen_at=case when team_seen is null then s.team_seen_at else greatest(coalesce(s.team_seen_at,team_seen),team_seen) end,
   updated_at=greatest(s.updated_at,coalesce(newest,s.updated_at)) where s.id=t.id;
  if owner_seen is not null then
   insert into public.book_support_reads(user_id,ticket_id,seen_at) values(r.owner_id,t.id,owner_seen)
   on conflict(user_id,ticket_id) do update set seen_at=greatest(book_support_reads.seen_at,excluded.seen_at);
  end if;
 end loop;
 result:=jsonb_build_object('conversas_criadas',threads,'mensagens_copiadas',messages,'mensagens_ja_copiadas',existing,'pendentes',pending);
 insert into public.book_chat_migration(report) values(result)
 on conflict(id) do update set runs=book_chat_migration.runs+1,report=excluded.report;
 return result;
end $$;
revoke all on function public.book_migrate_ticket_chats() from public,anon,authenticated;

-- Depois da cópia, a lista antiga não aceita mensagem nova (continua legível como histórico).
create or replace function public.book_legacy_chat_closed()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.collection='conversasSuporte' and auth.uid() is not null and public.book_chat_migrated() then
  raise sqlstate '42501' using message='O chat dos chamados mudou de lugar. Atualize a página para continuar a conversa.';
 end if;
 return new;
end $$;
revoke all on function public.book_legacy_chat_closed() from public,anon,authenticated;
drop trigger if exists book_legacy_chat_closed on public.book_records;
create trigger book_legacy_chat_closed before insert or update on public.book_records for each row when (new.collection='conversasSuporte') execute function public.book_legacy_chat_closed();

revoke all on function public.book_can_support(uuid),public.book_support_is_open(uuid),public.book_support_send(uuid,text,text,bigint,text),public.book_support_read(uuid,timestamptz),
 public.book_support_invite(uuid,uuid,uuid),public.book_support_summary(),public.book_chat_migrated(),public.book_notifications(),public.book_ticket_thread(text),
 public.book_ticket_post(uuid,text,text,text,uuid,jsonb),public.book_ticket_read(text,timestamptz),public.book_ticket_chats(integer) from public,anon;
grant execute on function public.book_can_support(uuid),public.book_support_is_open(uuid),public.book_support_send(uuid,text,text,bigint,text),public.book_support_read(uuid,timestamptz),
 public.book_support_invite(uuid,uuid,uuid),public.book_support_summary(),public.book_chat_migrated(),public.book_notifications(),public.book_ticket_thread(text),
 public.book_ticket_post(uuid,text,text,text,uuid,jsonb),public.book_ticket_read(text,timestamptz),public.book_ticket_chats(integer) to authenticated;
notify pgrst,'reload schema';
commit;
