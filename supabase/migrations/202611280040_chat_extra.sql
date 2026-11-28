-- Chat, parte 2 (28/11/2026): remover participante, favoritos por pessoa, etiquetas na conversa
-- e as listas que a tela nova lê (anexo, favorito e etiquetas na lista dos chamados; conversa da
-- equipe com leitura). SÓ ADITIVA: cria tabelas e funções novas; não altera nem apaga dado
-- existente e não redefine nenhuma função ou política das migrações anteriores. As funções da
-- 31 e da 35 (book_ticket_chats, book_support_invite, book_team_post e as demais) continuam iguais.
-- Pode ser reaplicada.
-- Regras:
-- * remover participante: só quem pode chamar (equipe que participa do chamado aberto); a linha
--   removida vai inteira para book_chat_audit e a conversa ganha o aviso de sistema;
-- * favorito: cada pessoa marca as mensagens que ela pode ler; ninguém vê o favorito de outro;
-- * etiqueta: só a equipe vê, cria e marca; cliente e governança não veem etiqueta nenhuma.
begin;
do $$ begin
 if to_regprocedure('public.book_ticket_chats(integer)') is null or to_regprocedure('public.book_team_post(uuid,text,text,uuid,jsonb,uuid)') is null then
  raise exception 'Aplique as migrações 31 e 35 primeiro.'; end if;
end $$;

-- Auditoria das ações novas (participante removido, etiqueta criada, marcada ou retirada).
-- Sem chave estrangeira: o registro fica mesmo se a conversa um dia sumir.
create table if not exists public.book_chat_audit(
 id bigint generated always as identity primary key,
 ticket_id uuid,
 actor_id uuid not null,
 action text not null check(action in ('participante_removido','etiqueta_criada','etiqueta_marcada','etiqueta_retirada')),
 detail jsonb not null default '{}'::jsonb check(jsonb_typeof(detail)='object'),
 created_at timestamptz not null default now()
);
create index if not exists book_chat_audit_ticket on public.book_chat_audit(ticket_id,created_at);

-- Favoritos: uma linha por pessoa e mensagem (suporte = book_support_messages, equipe = book_team_messages).
create table if not exists public.book_chat_favorites(
 user_id uuid not null references public.book_profiles(id) on delete cascade,
 source text not null check(source in ('suporte','equipe')),
 message_id uuid not null,
 created_at timestamptz not null default now(),
 primary key(user_id,source,message_id)
);

-- Etiquetas da conversa: catálogo próprio do chat (cores do protótipo: n cinza, o laranja,
-- g verde, b azul) e a marcação por conversa (book_support_tickets).
create table if not exists public.book_chat_tags(
 id uuid primary key default gen_random_uuid(),
 name text not null check(length(btrim(name)) between 1 and 40 and name=btrim(name)),
 color text not null check(color in ('n','o','g','b')),
 created_by uuid not null references public.book_profiles(id),
 created_at timestamptz not null default now()
);
create unique index if not exists book_chat_tags_name on public.book_chat_tags(lower(name));
create table if not exists public.book_chat_ticket_tags(
 ticket_id uuid not null references public.book_support_tickets(id) on delete cascade,
 tag_id uuid not null references public.book_chat_tags(id),
 added_by uuid not null references public.book_profiles(id),
 added_at timestamptz not null default now(),
 primary key(ticket_id,tag_id)
);

alter table public.book_chat_audit enable row level security;
alter table public.book_chat_favorites enable row level security;
alter table public.book_chat_tags enable row level security;
alter table public.book_chat_ticket_tags enable row level security;
revoke all on public.book_chat_audit,public.book_chat_favorites,public.book_chat_tags,public.book_chat_ticket_tags from public,anon,authenticated;
-- Mesmo cuidado da 43: a sequência nova (identidade da auditoria) não fica aberta. Quem grava
-- são as funções security definer abaixo, então nenhum papel da aplicação precisa dela.
revoke all on sequence public.book_chat_audit_id_seq from public,anon,authenticated;
grant select on public.book_chat_audit,public.book_chat_favorites,public.book_chat_tags,public.book_chat_ticket_tags to authenticated;
drop policy if exists book_chat_audit_read on public.book_chat_audit;
create policy book_chat_audit_read on public.book_chat_audit for select to authenticated using(public.book_is_master());
drop policy if exists book_chat_favorites_own on public.book_chat_favorites;
create policy book_chat_favorites_own on public.book_chat_favorites for select to authenticated using(user_id=auth.uid());
drop policy if exists book_chat_tags_read on public.book_chat_tags;
create policy book_chat_tags_read on public.book_chat_tags for select to authenticated using(public.book_is_admin() and public.book_can_tab('chat'));
drop policy if exists book_chat_ticket_tags_read on public.book_chat_ticket_tags;
create policy book_chat_ticket_tags_read on public.book_chat_ticket_tags for select to authenticated using(public.book_is_admin() and public.book_can_support(ticket_id));

-- Remover alguém que foi chamado (pessoa ou setor). Mesmas regras de book_support_invite (35):
-- só a equipe que participa, com o chamado aberto. Quem abriu o chamado não é participante
-- chamado e não sai por aqui.
create or replace function public.book_support_remove(ticket uuid,target_user uuid default null,target_sector uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor public.book_profiles; removed public.book_support_participants; label text;
begin
 if num_nonnulls(target_user,target_sector)<>1 or ticket is null then raise sqlstate '22023' using message='Escolha uma pessoa ou um setor.'; end if;
 select * into actor from public.book_profiles where id=auth.uid();
 if not public.book_is_admin() or not public.book_can_support(ticket) then raise sqlstate '42501' using message='Somente quem chama alguém pode remover da conversa.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('book-support:'||ticket::text,0));
 if not public.book_support_is_open(ticket) then raise sqlstate '42501' using message='Chamado fechado: reabra para escrever.'; end if;
 delete from public.book_support_participants p where p.ticket_id=ticket
  and (p.user_id=target_user or p.sector_id=target_sector) returning * into removed;
 if removed.id is null then
  return jsonb_build_object('ticket',ticket,'user',target_user,'sector',target_sector,'removed',false);
 end if;
 label:=coalesce((select p.nome from public.book_profiles p where p.id=removed.user_id),'setor '||(select s.name from public.book_sectors s where s.id=removed.sector_id),'participante');
 insert into public.book_chat_audit(ticket_id,actor_id,action,detail)
 values(ticket,actor.id,'participante_removido',jsonb_build_object('participante',to_jsonb(removed),'nome',label));
 if (select count(*) from public.book_support_messages x where x.ticket_id=ticket)<1000 then
  insert into public.book_support_messages(ticket_id,author_id,author_name,master,body,kind)
  values(ticket,actor.id,actor.nome,actor.mestre,actor.nome||' removeu '||label||' da conversa.','sistema');
 end if;
 update public.book_support_tickets set version=version+1,updated_at=now() where id=ticket;
 return jsonb_build_object('ticket',ticket,'user',target_user,'sector',target_sector,'removed',true);
end $$;

-- A pessoa lê a mensagem? Mesmas regras das políticas de leitura (31 e 35); mensagem apagada não conta.
create or replace function public.book_chat_message_visible(origin text,message uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case origin
  when 'suporte' then exists(select 1 from public.book_support_messages m where m.id=message and m.deleted_at is null
   and public.book_can_support(m.ticket_id) and (m.kind not in ('nota','sistema') or public.book_is_admin()))
  when 'equipe' then exists(select 1 from public.book_team_messages m where m.id=message and m.deleted_at is null
   and public.book_can_tab('avaliacoes') and (m.kind<>'nota' or public.book_is_admin()))
  else false end;
$$;
-- Marca ou desmarca o favorito da própria pessoa.
create or replace function public.book_chat_favorite(origin text,message uuid,favorite boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if origin is null or origin not in ('suporte','equipe') or message is null or favorite is null then raise sqlstate '22023' using message='Favorito inválido.'; end if;
 if not exists(select 1 from public.book_profiles where id=auth.uid()) then raise sqlstate '42501' using message='Perfil não autorizado.'; end if;
 if favorite then
  if not public.book_chat_message_visible(origin,message) then raise sqlstate '42501' using message='Mensagem indisponível.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('book-chat-favorite:'||auth.uid()::text,0));
  if not exists(select 1 from public.book_chat_favorites f where f.user_id=auth.uid() and f.source=origin and f.message_id=message)
   and (select count(*) from public.book_chat_favorites f where f.user_id=auth.uid())>=500 then
   raise sqlstate '22023' using message='Limite de 500 favoritos.'; end if;
  insert into public.book_chat_favorites(user_id,source,message_id) values(auth.uid(),origin,message) on conflict do nothing;
 else
  delete from public.book_chat_favorites f where f.user_id=auth.uid() and f.source=origin and f.message_id=message;
 end if;
 return jsonb_build_object('origem',origin,'id',message,'favorita',favorite);
end $$;

-- Catálogo de etiquetas do chat: lista e, com nome e cor, cria uma nova.
create or replace function public.book_chat_tag_catalog(new_name text default null,new_color text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare created public.book_chat_tags;
begin
 if not public.book_is_admin() or not public.book_can_tab('chat') then raise sqlstate '42501' using message='Somente a equipe usa etiquetas.'; end if;
 if new_name is not null then
  if length(btrim(new_name)) not between 1 and 40 or new_color is null or new_color not in ('n','o','g','b') then raise sqlstate '22023' using message='Nome ou cor da etiqueta inválidos.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('book-chat-tags',0));
  if exists(select 1 from public.book_chat_tags t where lower(t.name)=lower(btrim(new_name))) then raise sqlstate '22023' using message='Já existe uma etiqueta com esse nome.'; end if;
  if (select count(*) from public.book_chat_tags)>=100 then raise sqlstate '22023' using message='Limite de 100 etiquetas.'; end if;
  insert into public.book_chat_tags(name,color,created_by) values(btrim(new_name),new_color,auth.uid()) returning * into created;
  insert into public.book_chat_audit(actor_id,action,detail) values(auth.uid(),'etiqueta_criada',to_jsonb(created));
 end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'nome',t.name,'cor',t.color) order by lower(t.name)) from public.book_chat_tags t),'[]'::jsonb);
end $$;
-- Marca ou retira uma etiqueta da conversa. Vale também com o chamado fechado (organizar o
-- histórico não escreve na conversa). Até 10 etiquetas por conversa.
create or replace function public.book_chat_tag_set(ticket uuid,tag uuid,tagged boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare changed integer;
begin
 if ticket is null or tag is null or tagged is null then raise sqlstate '22023' using message='Etiqueta inválida.'; end if;
 if not public.book_is_admin() or not public.book_can_tab('chat') or not public.book_can_support(ticket) then raise sqlstate '42501' using message='Somente a equipe da conversa usa etiquetas.'; end if;
 if not exists(select 1 from public.book_chat_tags t where t.id=tag) then raise sqlstate '22023' using message='Etiqueta inexistente.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('book-support:'||ticket::text,0));
 if tagged then
  if not exists(select 1 from public.book_chat_ticket_tags x where x.ticket_id=ticket and x.tag_id=tag)
   and (select count(*) from public.book_chat_ticket_tags x where x.ticket_id=ticket)>=10 then
   raise sqlstate '22023' using message='Use até 10 etiquetas por conversa.'; end if;
  insert into public.book_chat_ticket_tags(ticket_id,tag_id,added_by) values(ticket,tag,auth.uid()) on conflict do nothing;
 else
  delete from public.book_chat_ticket_tags x where x.ticket_id=ticket and x.tag_id=tag;
 end if;
 get diagnostics changed=row_count;
 if changed>0 then
  insert into public.book_chat_audit(ticket_id,actor_id,action,detail)
  values(ticket,auth.uid(),case when tagged then 'etiqueta_marcada' else 'etiqueta_retirada' end,
   jsonb_build_object('etiqueta',tag,'nome',(select t.name from public.book_chat_tags t where t.id=tag)));
 end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'nome',t.name,'cor',t.color) order by lower(t.name))
  from public.book_chat_ticket_tags x join public.book_chat_tags t on t.id=x.tag_id where x.ticket_id=ticket),'[]'::jsonb);
end $$;

-- Lista da tela nova: a mesma de book_ticket_chats (quem vê o quê continua decidido lá) com
-- o anexo de cada mensagem, o favorito da própria pessoa e, para a equipe, as etiquetas.
create or replace function public.book_chat_threads(page_size integer default 100)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare staff boolean:=public.book_is_admin(); base jsonb;
begin
 base:=public.book_ticket_chats(page_size);
 return coalesce((select jsonb_agg(c.value||jsonb_build_object(
   'etiquetas',case when staff then coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'nome',t.name,'cor',t.color) order by lower(t.name))
     from public.book_chat_ticket_tags x join public.book_chat_tags t on t.id=x.tag_id where x.ticket_id=(c.value->>'id')::uuid),'[]'::jsonb) else '[]'::jsonb end,
   'mensagens',coalesce((select jsonb_agg(m.value||jsonb_build_object(
     'anexo',case when sm.deleted_at is null then sm.attachment end,
     'favorita',exists(select 1 from public.book_chat_favorites f where f.user_id=auth.uid() and f.source='suporte' and f.message_id=sm.id)) order by m.ordinality)
    from jsonb_array_elements(c.value->'mensagens') with ordinality m left join public.book_support_messages sm on sm.id=(m.value->>'id')::uuid),'[]'::jsonb))
  order by c.ordinality) from jsonb_array_elements(base) with ordinality c),'[]'::jsonb);
end $$;

-- Conversa da equipe (book_team_messages) no chat: as últimas mensagens, com anexo, favorito,
-- "lida" (alguém além do autor já leu) e a leitura da própria pessoa.
create or replace function public.book_team_chat(page_size integer default 200)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare mine timestamptz;
begin
 if not public.book_is_admin() or not public.book_can_tab('avaliacoes') then raise sqlstate '42501' using message='Sem acesso à conversa da equipe.'; end if;
 if page_size is null or page_size not between 1 and 500 then raise sqlstate '22023' using message='Página inválida.'; end if;
 select r.seen_at into mine from public.book_team_reads r where r.user_id=auth.uid();
 return jsonb_build_object('vistoEm',mine,'mensagens',coalesce((select jsonb_agg(jsonb_build_object(
   'id',x.id,'autorTipo','admin','autorNome',x.author_name,'minha',x.author_id=auth.uid(),'tipo',x.kind,'texto',x.body,
   'criadaEm',x.created_at,'editadaEm',x.edited_at,'apagada',x.deleted_at is not null,'respostaA',x.reply_to,'alvoNome',x.target_name,
   'anexo',case when x.deleted_at is null then x.attachment end,
   'favorita',exists(select 1 from public.book_chat_favorites f where f.user_id=auth.uid() and f.source='equipe' and f.message_id=x.id),
   'lida',exists(select 1 from public.book_team_reads r where r.user_id<>x.author_id and r.seen_at>=x.created_at),
   'naoLida',x.author_id<>auth.uid() and x.created_at>coalesce(mine,'-infinity'::timestamptz)) order by x.created_at,x.id)
  from (select * from public.book_team_messages t order by t.created_at desc,t.id desc limit page_size) x),'[]'::jsonb));
end $$;

revoke all on function public.book_support_remove(uuid,uuid,uuid),public.book_chat_message_visible(text,uuid),public.book_chat_favorite(text,uuid,boolean),
 public.book_chat_tag_catalog(text,text),public.book_chat_tag_set(uuid,uuid,boolean),public.book_chat_threads(integer),public.book_team_chat(integer) from public,anon;
grant execute on function public.book_support_remove(uuid,uuid,uuid),public.book_chat_message_visible(text,uuid),public.book_chat_favorite(text,uuid,boolean),
 public.book_chat_tag_catalog(text,text),public.book_chat_tag_set(uuid,uuid,boolean),public.book_chat_threads(integer),public.book_team_chat(integer) to authenticated;
notify pgrst,'reload schema';
commit;
