-- Velocidade com os dados reais (28/11/2026): com 12.924 cards, a carga do painel passava do
-- tempo-limite do Supabase (statement timeout), e o painel abria vazio.
-- * Índice book_records(collection, id desc): a lista pede "collection = X order by id desc limit
--   101"; sem índice o banco conferia a permissão (RLS) em todos os registros antes de ordenar.
--   Com o índice ele lê já na ordem e para nos primeiros que a pessoa pode ver.
-- * book_counts: era security invoker e conferia a permissão linha por linha em todos os
--   registros. Agora confere uma vez por coleção e uma vez por condomínio, com as mesmas regras da
--   política de leitura de book_records (migrações 02, 09 e 22).
-- Só aditiva: um índice novo e a mesma função com o mesmo resultado; nenhum dado muda.
begin;
create index if not exists book_records_collection_id on public.book_records(collection,id desc);

create or replace function public.book_counts()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 me uuid:=auth.uid();
 admin boolean:=coalesce(public.book_is_admin(),false);
 can_chamados boolean:=coalesce(public.book_can_collection('chamados',false),false);
 can_cards boolean:=coalesce(public.book_can_collection('ordensServico',false),false);
 hotels text[];
 result jsonb;
begin
 if me is null then raise sqlstate '42501' using message='Entre novamente para continuar.'; end if;
 -- Condomínios que a pessoa pode ver: a função de permissão roda uma vez por condomínio.
 select coalesce(array_agg(h),'{}') into hotels from (
  select distinct r.hotel h from public.book_records r
  where r.collection in ('chamados','ordensServico') and r.hotel is not null
 ) d where public.book_can_hotel(d.h);
 select jsonb_build_object(
  'chamados',count(*) filter(where r.collection='chamados'),
  'abertos',count(*) filter(where r.collection='chamados' and coalesce(r.data->>'status','Aberto')='Aberto'),
  'fechados',count(*) filter(where r.collection='chamados' and r.data->>'status'='Fechado'),
  'ordensServico',count(*) filter(where r.collection='ordensServico'))
 into result
 from public.book_records r
 where r.collection in ('chamados','ordensServico')
  and r.hotel=any(hotels)
  and ((r.collection='chamados' and can_chamados) or (r.collection='ordensServico' and can_cards))
  and (admin or (r.owner_id=me and r.collection='chamados'));
 return result;
end $$;
revoke all on function public.book_counts() from public,anon;
grant execute on function public.book_counts() to authenticated;
notify pgrst,'reload schema';
commit;
