-- Pacote P6 (Bases): telas Condomínios, Onboarding e Estoque iguais ao protótipo.
-- * book_apartments ganha bloco, quartos, hóspedes, aceita pet, fechadura eletrônica (só sim ou
--   não: senha não entra, decisão 10B), data de cadastro e uma versão para edição sem atropelo.
--   Os apartamentos que já existem ficam com esses campos vazios ("não informado"); a data de
--   cadastro deles vem da auditoria do catálogo (book_catalog_audit) quando houver registro.
-- * Nome de condomínio único sem contar maiúscula nem acento ("Xangô" e "XANGO" juntos não).
-- * book_condominium_summary: tabela Condomínios (apartamentos, cards abertos, vistorias vencidas).
-- * book_apartment_register: Onboarding cadastra um apartamento com os campos novos.
-- * book_apartment_profile_save: edita os campos novos (o número e o condomínio não mudam).
-- Só aditiva: não apaga nem muda dado existente, não cria gatilho e não redefine funções de
-- outras migrações.
-- Pode ser reaplicada.
begin;
do $$ begin
 if to_regprocedure('public.book_hotel_folder(text)') is null or to_regprocedure('public.book_inspection_coverage()') is null
 then raise exception 'Aplique as migrações até a 43 primeiro.'; end if;
end $$;

-- Colunas novas. Sem valor conhecido = vazio (null); a versão começa em 0.
alter table public.book_apartments add column if not exists block text;
alter table public.book_apartments add column if not exists bedrooms smallint;
alter table public.book_apartments add column if not exists guests smallint;
alter table public.book_apartments add column if not exists accepts_pet boolean;
alter table public.book_apartments add column if not exists electronic_lock boolean;
alter table public.book_apartments add column if not exists created_at timestamptz;
alter table public.book_apartments add column if not exists profile_version bigint not null default 0;
-- O padrão vale só para os apartamentos cadastrados daqui em diante.
alter table public.book_apartments alter column created_at set default now();
do $$ begin
 if not exists(select 1 from pg_constraint where conname='book_apartments_profile_check' and conrelid='public.book_apartments'::regclass) then
  alter table public.book_apartments add constraint book_apartments_profile_check check(
   (block is null or block ~ '^[A-Z0-9][A-Z0-9 -]{0,9}$')
   and (bedrooms is null or bedrooms between 0 and 20)
   and (guests is null or guests between 1 and 50)
   and profile_version>=0);
 end if;
end $$;
-- Data de cadastro dos apartamentos que já existiam: o primeiro registro do Onboarding, se houver.
update public.book_apartments a set created_at=s.first_at
from (select au.hotel,u.unit,min(au.created_at) first_at from public.book_catalog_audit au
 cross join lateral unnest(au.apartments) u(unit) where au.kind in ('condominium','apartments') group by au.hotel,u.unit) s
where a.created_at is null and a.hotel=s.hotel and upper(a.apartment)=upper(s.unit);

-- Nome único sem contar maiúscula nem acento. Se o banco já tiver dois assim, para com os nomes.
do $$
declare clash text;
begin
 select string_agg(names,'; ') into clash from (
  select string_agg(name,', ' order by name) names from public.book_condominiums group by lower(public.book_hotel_folder(name)) having count(*)>1
 ) d;
 if clash is not null then raise exception 'Condomínios com o mesmo nome sem contar acento ou maiúscula: %. Renomeie antes de aplicar.',clash; end if;
end $$;
-- Junta as duas regras que já existiam: minúscula (índice da 16) e pasta sem acento (índice da 41).
-- Recusa com o mesmo código da 41 (23505); a tela avisa "Esse condomínio já existe" antes.
create unique index if not exists book_condominiums_name_fold on public.book_condominiums(lower(public.book_hotel_folder(name)));

-- Tabela Condomínios: só quem tem a aba Condomínios. Cards abertos aparecem para quem tem a aba
-- de cards (mesma regra da Visão geral: fora Finalizado e Recusado) e vistorias vencidas para quem
-- tem a aba Vistorias (mesma conta da tela Vistorias, book_inspection_coverage). Sem a aba: null.
create or replace function public.book_condominium_summary()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare cards_ok boolean; inspections_ok boolean; coverage jsonb; result jsonb;
begin
 if not public.book_is_admin() or not public.book_can_tab('condominios') then raise sqlstate '42501' using message='Sem acesso a Condomínios.'; end if;
 cards_ok:=public.book_can_tab('os');
 inspections_ok:=public.book_can_tab('vistorias');
 if inspections_ok then coverage:=public.book_inspection_coverage(); end if;
 with hotels as(select c.name hotel from public.book_condominiums c where c.archived_at is null and c.name<>'Unique' and public.book_can_hotel(c.name)),
 units as(select a.hotel,count(*) n from public.book_apartments a where a.archived_at is null group by a.hotel),
 cards as(select public.book_hotel_name(r.hotel) hotel,count(*) n from public.book_records r
  left join public.book_flow_meta m on m.source='ordensServico' and m.record_id=r.id
  where cards_ok and r.collection='ordensServico' and public.book_service_stage(r.data->>'status',m.phase) not in ('Resolvido','Recusa proprietário')
  group by 1),
 late as(select x->>'hotel' hotel,count(*) n from jsonb_array_elements(coalesce(coverage->'rows','[]')) x where x->>'status'='overdue' group by 1)
 select jsonb_build_object('cards',cards_ok,'inspections',inspections_ok,'rows',coalesce(jsonb_agg(jsonb_build_object(
  'hotel',h.hotel,'apartments',coalesce(u.n,0),
  'openCards',case when cards_ok then coalesce(c.n,0) end,
  'overdueInspections',case when inspections_ok then coalesce(l.n,0) end) order by h.hotel),'[]'))
 into result
 from hotels h left join units u on u.hotel=h.hotel left join cards c on c.hotel=h.hotel left join late l on l.hotel=h.hotel;
 return result;
end $$;

-- Validação comum dos campos novos (bloco em maiúsculas, números nos limites).
create or replace function public.book_apartment_profile_valid(unit_block text,unit_bedrooms integer,unit_guests integer)
returns boolean language sql immutable set search_path='' as $$
 select (unit_block is null or unit_block ~ '^[A-Z0-9][A-Z0-9 -]{0,9}$')
  and (unit_bedrooms is null or unit_bedrooms between 0 and 20)
  and (unit_guests is null or unit_guests between 1 and 50);
$$;
create or replace function public.book_apartment_json(a public.book_apartments)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('hotel',a.hotel,'apartment',a.apartment,'block',a.block,'bedrooms',a.bedrooms,
  'guests',a.guests,'pet',a.accepts_pet,'lock',a.electronic_lock,'createdAt',a.created_at,'version',a.profile_version);
$$;

-- Onboarding: cadastra um apartamento num condomínio que a conta acessa.
create or replace function public.book_apartment_register(site text,unit text,unit_block text default null,
 unit_bedrooms integer default null,unit_guests integer default null,unit_pet boolean default null,unit_lock boolean default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare clean_unit text:=upper(trim(coalesce(unit,''))); clean_block text:=nullif(upper(regexp_replace(trim(coalesce(unit_block,'')),'[[:space:]]+',' ','g')),''); r public.book_apartments;
begin
 if not public.book_is_admin() or not public.book_can_tab('onboarding') or site is null or not public.book_can_hotel(site)
 then raise sqlstate '42501' using message='Sem acesso ao Onboarding deste condomínio.'; end if;
 if clean_unit !~ '^[A-Z0-9]{1,16}$' or not public.book_apartment_profile_valid(clean_block,unit_bedrooms,unit_guests)
 then raise sqlstate '22023' using message='Número, bloco, quartos ou hóspedes inválidos.'; end if;
 -- Mesma trava do cadastro em lote (book_catalog_add): nada de dois cadastros ao mesmo tempo.
 perform pg_advisory_xact_lock(72491002);
 if not exists(select 1 from public.book_condominiums where name=site and archived_at is null)
 then raise sqlstate '22023' using message='Condomínio indisponível.'; end if;
 if exists(select 1 from public.book_apartments a where a.hotel=site and upper(a.apartment)=clean_unit)
 then raise sqlstate 'PT409' using message='Esse apartamento já está cadastrado.'; end if;
 if (select count(*) from public.book_apartments)>=10000 then raise sqlstate '22023' using message='Limite do catálogo atingido.'; end if;
 insert into public.book_apartments(hotel,apartment,block,bedrooms,guests,accepts_pet,electronic_lock,created_at)
  values(site,clean_unit,clean_block,unit_bedrooms,unit_guests,unit_pet,unit_lock,now()) returning * into r;
 insert into public.book_catalog_audit(actor_id,kind,hotel,apartments) values(auth.uid(),'apartments',site,array[clean_unit]);
 return public.book_apartment_json(r);
end $$;

-- Editar bloco, quartos, hóspedes, pet e fechadura. Quem edita: aba Onboarding ou Condomínios.
create or replace function public.book_apartment_profile_save(site text,unit text,expected_version bigint,unit_block text,
 unit_bedrooms integer,unit_guests integer,unit_pet boolean,unit_lock boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare clean_block text:=nullif(upper(regexp_replace(trim(coalesce(unit_block,'')),'[[:space:]]+',' ','g')),''); r public.book_apartments;
begin
 if not public.book_is_admin() or not (public.book_can_tab('onboarding') or public.book_can_tab('condominios'))
  or site is null or not public.book_can_hotel(site)
 then raise sqlstate '42501' using message='Sem acesso a este condomínio.'; end if;
 if expected_version is null or expected_version<0 or not public.book_apartment_profile_valid(clean_block,unit_bedrooms,unit_guests)
 then raise sqlstate '22023' using message='Bloco, quartos ou hóspedes inválidos.'; end if;
 select a.* into r from public.book_apartments a join public.book_condominiums c on c.name=a.hotel
  where a.hotel=site and a.apartment=unit and a.archived_at is null and c.archived_at is null for update of a;
 if not found then raise sqlstate '22023' using message='Apartamento indisponível.'; end if;
 if r.profile_version<>expected_version then raise sqlstate 'PT409' using message='Apartamento alterado por outra pessoa. Abra de novo antes de salvar.'; end if;
 update public.book_apartments set block=clean_block,bedrooms=unit_bedrooms,guests=unit_guests,accepts_pet=unit_pet,
  electronic_lock=unit_lock,profile_version=profile_version+1 where hotel=site and apartment=unit returning * into r;
 insert into public.book_catalog_audit(actor_id,kind,hotel,apartments) values(auth.uid(),'apartment_profile',site,array[unit]);
 return public.book_apartment_json(r);
end $$;

revoke all on function public.book_condominium_summary(),public.book_apartment_profile_valid(text,integer,integer),
 public.book_apartment_json(public.book_apartments),public.book_apartment_register(text,text,text,integer,integer,boolean,boolean),
 public.book_apartment_profile_save(text,text,bigint,text,integer,integer,boolean,boolean) from public,anon;
grant execute on function public.book_condominium_summary(),public.book_apartment_register(text,text,text,integer,integer,boolean,boolean),
 public.book_apartment_profile_save(text,text,bigint,text,integer,integer,boolean,boolean) to authenticated;
revoke all on function public.book_apartment_profile_valid(text,integer,integer),public.book_apartment_json(public.book_apartments) from authenticated;
notify pgrst,'reload schema';
commit;
