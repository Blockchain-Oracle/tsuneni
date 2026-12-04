// The Try funding route's ledger (Postgres, server only). It records every test wallet and every grant, so limits are
// checked and grants reserved atomically, a request is answered the same way twice, and the hash of every funding
// transaction is stored before anyone is told it was sent.
import postgres from "postgres";

type Sql = ReturnType<typeof postgres>;

let sql: Sql | null = null;
let ready: Promise<void> | null = null;

async function init(s: Sql) {
  await s`create schema if not exists try_ledger`;
  await s`create table if not exists try_ledger.wallets (
    address text primary key,
    ip text not null,
    day date not null default (now() at time zone 'utc')::date,
    created_at timestamptz not null default now()
  )`;
  await s`create index if not exists wallets_ip_day on try_ledger.wallets (ip, day)`;
  // wallets funded through the judge link: capped in total (TRY_LIMITS.judgeWallets)
  await s`alter table try_ledger.wallets add column if not exists judge boolean not null default false`;
  await s`create table if not exists try_ledger.grants (
    id bigserial primary key,
    address text not null,
    chain_id integer not null,
    day date not null default (now() at time zone 'utc')::date,
    eth numeric not null,
    weth numeric not null,
    usdc numeric not null,
    budget numeric not null,
    status text not null default 'queued',
    tx text,
    error text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`;
  await s`create index if not exists grants_queue on try_ledger.grants (chain_id, status)`;
  await s`create index if not exists grants_address_day on try_ledger.grants (address, chain_id, day)`;
  // the landing's one-tap live loop: every press, its limits (per day, per IP) and its three transactions once found
  await s`create table if not exists try_ledger.loops (
    id bigserial primary key,
    ip text not null,
    day date not null default (now() at time zone 'utc')::date,
    status text not null default 'sending',
    tx text,
    block bigint,
    origin_ms bigint,
    from_tick integer,
    to_tick integer,
    request_id text,
    reactive_tx text,
    callback_tx text,
    callback_ms bigint,
    latency_ms bigint,
    outcome integer,
    error text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`;
  await s`create index if not exists loops_day on try_ledger.loops (day, ip)`;
  // the demo trader's trades, pressed from a follower's page so their copy lands in front of them
  await s`create table if not exists try_ledger.trades (
    id bigserial primary key,
    ip text not null,
    day date not null default (now() at time zone 'utc')::date,
    status text not null default 'sending',
    side text,
    tx text,
    block bigint,
    origin_ms bigint,
    error text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`;
  await s`create index if not exists trades_day on try_ledger.trades (day, ip)`;
}

/** The ledger, or null when the route isn't configured (no database): the app then shows `faucet-down`. */
export async function ledger(): Promise<Sql | null> {
  const url = process.env.TRY_DATABASE_URL;
  if (!url) return null;
  sql ??= postgres(url, { max: 5, idle_timeout: 30, connect_timeout: 10 });
  ready ??= init(sql).catch((e) => {
    ready = null; // try again on the next request
    throw e;
  });
  await ready;
  return sql;
}
