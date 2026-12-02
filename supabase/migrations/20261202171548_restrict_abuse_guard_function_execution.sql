revoke all on function private.guard_like_rate_limit() from public,anon,authenticated;
revoke all on function private.guard_block_rate_limit() from public,anon,authenticated;
revoke all on function private.guard_report_rate_limit_and_size() from public,anon,authenticated;
revoke all on function private.enforce_interaction_rate_limit_impl(bigint,text) from public,anon,authenticated;
grant execute on function private.enforce_interaction_rate_limit_impl(bigint,text) to service_role;
