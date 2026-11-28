-- Tipos de serviço enxugados (decisões 4B e 1A de 28/11/2026): 8 tipos e Outros.
-- O card guarda o tipo (tipoServico) e, quando vier do Pipefy, o nome original (tipoServicoOriginal).
-- O mesmo mapeamento existe em scripts/service-types.js para a importação; os testes conferem os dois.
begin;
do $$ begin if to_regclass('public.book_sectors') is null then raise exception 'Aplique a migração 30 primeiro.'; end if; end $$;
create table if not exists public.book_service_types(
 code text primary key check(code ~ '^[a-z_]{2,40}$'),
 name text not null unique check(length(btrim(name)) between 2 and 60),
 position smallint not null unique
);
insert into public.book_service_types(code,name,position) values
 ('manutencao_interna','Manutenção interna',1),('patrimonio','Patrimônio',2),('ar_condicionado','Ar-condicionado',3),
 ('eletrica','Elétrica',4),('hidraulica','Hidráulica',5),('marcenaria','Marcenaria',6),
 ('persianas_cortinas','Persianas e cortinas',7),('tv_internet','TV e internet',8),('outros','Outros',9)
on conflict(code) do update set name=excluded.name,position=excluded.position;
alter table public.book_service_types enable row level security;
revoke all on public.book_service_types from public,anon,authenticated;
grant select on public.book_service_types to authenticated;
drop policy if exists book_service_types_read on public.book_service_types;
create policy book_service_types_read on public.book_service_types for select to authenticated using(true);

-- Chave de comparação: minúsculas, sem acento e sem pontuação. "Hidraulica" e "Hidráulica" são iguais.
create or replace function public.book_service_type_key(value text)
returns text language sql immutable set search_path='' as $$
 select nullif(btrim(regexp_replace(lower(translate(coalesce(value,''),'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ','aaaaaeeeeiiiiooooouuuucnaaaaaeeeeiiiiooooouuuucn')),'[^a-z0-9]+',' ','g')),'');
$$;
-- Tipo original do Pipefy para o tipo novo. Desconhecido vai para Outros (o original fica guardado).
-- "Aquecedores" fica em Outros até confirmação (decisão provisória de 28/11/2026).
create or replace function public.book_service_type_from_pipefy(original text)
returns text language sql immutable set search_path='' as $$
 select case when public.book_service_type_key(original) is null then null else case public.book_service_type_key(original)
  when 'manutencista interno' then 'manutencao_interna'
  when 'patrimonio' then 'patrimonio'
  when 'ar condicionado' then 'ar_condicionado'
  when 'tecnico de refrigeracao' then 'ar_condicionado'
  when 'eletrica' then 'eletrica'
  when 'eletricista' then 'eletrica'
  when 'resistencia' then 'eletrica'
  when 'hidraulica' then 'hidraulica'
  when 'encanador' then 'hidraulica'
  when 'sifao' then 'hidraulica'
  when 'desentupidora' then 'hidraulica'
  when 'marceneiro' then 'marcenaria'
  when 'persianas e cortinas' then 'persianas_cortinas'
  when 'tecnico tv a cabo e internet' then 'tv_internet'
  else 'outros' end end;
$$;
revoke all on function public.book_service_type_key(text),public.book_service_type_from_pipefy(text) from public,anon;
grant execute on function public.book_service_type_key(text),public.book_service_type_from_pipefy(text) to authenticated;
notify pgrst,'reload schema';
commit;
