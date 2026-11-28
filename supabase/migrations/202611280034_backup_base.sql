-- Inclui setores, chat, tipos de serviço, limites e aprovações na exportação privada do mestre.
-- O chat continua no grupo "colaboracao" (suporte e conversa da equipe já saem lá, com as colunas novas).
begin;
do $$ begin
 if to_regclass('public.book_owner_approvals') is null or to_regclass('public.book_support_participants') is null then raise exception 'Aplique as migrações 30 a 33 primeiro.';end if;
 if to_regprocedure('public.book_backup_v33(text[])') is null then alter function public.book_backup(text[]) rename to book_backup_v33;end if;
end $$;
revoke all on function public.book_backup_v33(text[]) from public,anon,authenticated;
create or replace function public.book_backup(selected text[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not public.book_is_master() then raise sqlstate '42501';end if;
 result:=public.book_backup_v33(selected);
 if 'cadastros'=any(selected) then
  result:=result||jsonb_build_object(
   'sectors',coalesce((select jsonb_agg(to_jsonb(s) order by s.name) from public.book_sectors s),'[]'),
   'sector_members',coalesce((select jsonb_agg(to_jsonb(m) order by m.sector_id,m.user_id) from public.book_sector_members m),'[]'),
   'service_types',coalesce((select jsonb_agg(to_jsonb(t) order by t.position) from public.book_service_types t),'[]'),
   'owner_spending_limits',coalesce((select jsonb_agg(to_jsonb(l) order by l.hotel,l.apartment) from public.book_owner_spending_limits l),'[]'));
 end if;
 if 'colaboracao'=any(selected) then
  result:=result||jsonb_build_object(
   'support_participants',coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from public.book_support_participants p),'[]'),
   'support_reads',coalesce((select jsonb_agg(to_jsonb(r) order by r.ticket_id,r.user_id) from public.book_support_reads r),'[]'),
   'team_reads',coalesce((select jsonb_agg(to_jsonb(r) order by r.user_id) from public.book_team_reads r),'[]'));
 end if;
 if 'ordensServico'=any(selected) then
  result:=result||jsonb_build_object('owner_approvals',coalesce((select jsonb_agg(to_jsonb(a) order by a.record_id) from public.book_owner_approvals a),'[]'));
 end if;
 if 'auditoria'=any(selected) then
  result:=result||jsonb_build_object(
   'sector_audit',coalesce((select jsonb_agg(to_jsonb(a) order by a.id) from public.book_sector_audit a),'[]'),
   'message_audit',coalesce((select jsonb_agg(to_jsonb(a) order by a.id) from public.book_message_audit a),'[]'),
   'owner_approval_audit',coalesce((select jsonb_agg(to_jsonb(a) order by a.id) from public.book_owner_approval_audit a),'[]'));
 end if;
 return result;
end $$;
revoke all on function public.book_backup(text[]) from public,anon;
grant execute on function public.book_backup(text[]) to authenticated;
notify pgrst,'reload schema';
commit;
