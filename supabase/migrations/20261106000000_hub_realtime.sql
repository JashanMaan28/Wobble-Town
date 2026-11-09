-- Wobbly Hub: a shared world where everyone walks around before jumping into a game.
--
-- Topic layout (all channels must be created with { config: { private: true } }):
--   hub:<world>             Presence only: who is in the hub. Any signed-in user may read and track.
--   hub:<world>:u:<uid>     One player's position, look and current game room.
--                           Only <uid> (the JWT subject) may send. Any signed-in user may read.
-- As with the game rooms, the sender of every position is fixed by the topic, so a client
-- never has to trust an "id" field inside a payload. Presence is only used to discover
-- which player topics to listen to; a fake presence entry just leads to a silent topic.

-- Read covers broadcast as well as presence, like the game rooms' shared topic, so joining the
-- channel is never refused. Nobody can broadcast here: the write policy below allows presence only.
create policy "hub topic: read"
  on realtime.messages for select to authenticated
  using (
    realtime.messages.extension in ('broadcast', 'presence')
    and split_part((select realtime.topic()), ':', 1) = 'hub'
    and split_part((select realtime.topic()), ':', 3) = ''
  );

create policy "hub topic: track presence"
  on realtime.messages for insert to authenticated
  with check (
    realtime.messages.extension = 'presence'
    and split_part((select realtime.topic()), ':', 1) = 'hub'
    and split_part((select realtime.topic()), ':', 3) = ''
  );

create policy "hub player topic: read"
  on realtime.messages for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and split_part((select realtime.topic()), ':', 1) = 'hub'
    and split_part((select realtime.topic()), ':', 3) = 'u'
  );

create policy "hub player topic: write"
  on realtime.messages for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and split_part((select realtime.topic()), ':', 1) = 'hub'
    and split_part((select realtime.topic()), ':', 3) = 'u'
    and split_part((select realtime.topic()), ':', 4) = (select auth.uid())::text
  );
