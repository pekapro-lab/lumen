create table if not exists lumen_daily_usage (
  day date primary key,
  total integer not null default 0,
  images integer not null default 0,
  videos integer not null default 0,
  texts integer not null default 0,
  updated_at timestamptz not null default now()
);
