-- Sobras da auditoria de permissões de 28/11/2026 (teste test/permissoes-cards.test.js):
-- * funções de gatilho do schema public não precisam de execute para anon nem PUBLIC
--   (a book_protect_partial_history, da migração 24, ficou sem revoke);
-- * anon não grava nada, então não precisa usar as sequências do schema public.
-- Só tira permissão de quem não usa; não muda dado nem regra. Pode ser reaplicada.
begin;
do $$ begin if to_regprocedure('public.book_hotel_folder(text)') is null then raise exception 'Aplique a migração 41 primeiro.'; end if; end $$;
do $$
declare f regprocedure;
begin
 for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prorettype='trigger'::regtype loop
  execute format('revoke all on function %s from public,anon',f);
 end loop;
end $$;
revoke all on all sequences in schema public from anon;
commit;
