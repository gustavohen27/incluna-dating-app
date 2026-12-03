alter table private.abuse_rate_limit_events
  drop constraint abuse_rate_limit_events_action_check;

alter table private.abuse_rate_limit_events
  add constraint abuse_rate_limit_events_action_check
  check (action = any (array['like'::text, 'block'::text, 'report'::text, 'pass'::text]));
