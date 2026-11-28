-- Financeiro por quem paga (pacote P8, item D3 do inventário, 28/11/2026): a tela do protótipo mostra,
-- por pagador, a quantidade de cards e as somas de serviço, material e total do período, com a linha
-- Total. O resumo de book_finance_history (10) só traz quantidade e total, e somar na tela fica errado
-- porque a lista vem em páginas de 50.
-- Só aditiva: cria uma função nova de leitura. Não cria tabela, não muda dado nem função existente.
-- Mesmas regras de book_finance_history: data financeira de book_finance_date, total = custo gravado
-- ou serviço + material, pagador vazio vira "Sem responsável". Como é security definer, as regras de
-- leitura de book_records (RLS da 02 e da 10) são repetidas aqui: administrador com a aba Financeiro
-- e só os condomínios liberados para ele.
begin;
do $$ begin
 if to_regprocedure('public.book_finance_date(jsonb)') is null or to_regprocedure('public.book_money(jsonb,boolean)') is null
  or to_regprocedure('public.book_can_collection(text,boolean)') is null then raise exception 'Aplique as migrações até a 10 primeiro.'; end if;
end $$;

create or replace function public.book_finance_payers(start_date date default null,end_date date default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not public.book_is_admin() or not public.book_can_tab('financeiro') or not public.book_can_collection('ordensServico') then
  raise sqlstate '42501' using message='Sem acesso ao financeiro.'; end if;
 if (start_date is null)<>(end_date is null) or (start_date is not null and start_date>=end_date) then
  raise sqlstate '22023' using message='Período inválido.'; end if;
 with source as materialized (
  select coalesce(nullif(trim(r.data#>>'{fechamento,responsavelPagamento}'),''),'Sem responsável') payer,
   coalesce(r.data->>'status','Aberta') status,
   public.book_money(r.data#>'{fechamento,valorServico}',false) service,
   public.book_money(r.data#>'{fechamento,valorMaterial}',false) material,
   case when r.data#>'{fechamento,custoTotal}' is null or r.data#>'{fechamento,custoTotal}'='null'::jsonb
    then public.book_money(r.data#>'{fechamento,valorServico}',false)+public.book_money(r.data#>'{fechamento,valorMaterial}',false)
    else public.book_money(r.data#>'{fechamento,custoTotal}',false) end total
  from public.book_records r
  where r.collection='ordensServico' and public.book_can_hotel(r.hotel)
   and (start_date is null or (public.book_finance_date(r.data)>=start_date and public.book_finance_date(r.data)<end_date))
 ), grouped as (
  select payer,count(*) cards,sum(service) service,sum(material) material,sum(total) total,
   coalesce(sum(total) filter(where status='Finalizada'),0) finalized
  from source group by payer
 )
 select jsonb_build_object(
  'payers',coalesce((select jsonb_agg(jsonb_build_object('payer',payer,'cards',cards,
    'service',to_char(service,'FM999999999999999990.00'),'material',to_char(material,'FM999999999999999990.00'),
    'total',to_char(total,'FM999999999999999990.00'),'finalized',to_char(finalized,'FM999999999999999990.00'))
   order by total desc,payer) from grouped),'[]'),
  'total',(select jsonb_build_object('cards',coalesce(sum(cards),0),
    'service',to_char(coalesce(sum(service),0),'FM999999999999999990.00'),'material',to_char(coalesce(sum(material),0),'FM999999999999999990.00'),
    'total',to_char(coalesce(sum(total),0),'FM999999999999999990.00'),'finalized',to_char(coalesce(sum(finalized),0),'FM999999999999999990.00'))
   from grouped)
 ) into result;
 return result;
end $$;
revoke all on function public.book_finance_payers(date,date) from public,anon;
grant execute on function public.book_finance_payers(date,date) to authenticated;
notify pgrst,'reload schema';
commit;
