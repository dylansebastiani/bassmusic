-- Small MP3 copies of uploaded tracks, for playback only. Additive: the original upload (path) is never changed,
-- and free downloads keep handing out the original. stream_of is the path the MP3 was made from, so a replaced
-- track never plays its old version (readers use stream_path only when stream_of = path).
alter table public.playlist_tracks add column if not exists stream_path text;
alter table public.playlist_tracks add column if not exists stream_of text;
