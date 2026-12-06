do $$begin
 begin insert into public.ks_live_reseller_dispatches(reseller_id,attempt_id,approver_id,approval_hash,approval_expires_at,credit_cost_units,balance_units) values('123','33333333-3333-4333-8333-333333333333','22222222-2222-4222-8222-222222222222',repeat('b',64),clock_timestamp()+interval '90 seconds',1000000,10000000);raise exception 'concurrent_dispatch_was_accepted';exception when others then if sqlerrm<>'reseller_reservation_busy' then raise;end if;end;
 if exists(select 1 from public.ks_live_reseller_dispatches) then raise exception 'failed dispatch left a row';end if;
 raise notice 'PASS: independent native PostgreSQL session blocks shared reseller dispatch';
end $$;