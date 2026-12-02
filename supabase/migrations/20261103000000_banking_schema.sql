create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  bank text not null,
  account_type text not null,
  account_mask text not null check (char_length(account_mask) = 4),
  balance numeric(14,2) not null default 0,
  monthly_spend numeric(14,2) not null default 0,
  spending_limit numeric(14,2) not null default 0,
  tone text not null default 'blue' check (tone in ('blue', 'violet')),
  created_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  merchant text not null,
  amount numeric(14,2) not null,
  status text not null check (status in ('Completed', 'Pending', 'Declined')),
  category text not null,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.transfers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  source_account_id uuid not null references public.accounts(id),
  recipient_email text not null,
  recipient_account_mask text not null,
  amount numeric(14,2) not null check (amount > 0),
  note text,
  status text not null default 'scheduled' check (status in ('scheduled', 'completed', 'failed')),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.accounts enable row level security;
alter table public.transactions enable row level security;
alter table public.transfers enable row level security;

create policy "Users read their profile" on public.profiles for select using (auth.uid() = id);
create policy "Users update their profile" on public.profiles for update using (auth.uid() = id);
create policy "Users manage their accounts" on public.accounts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users read account transactions" on public.transactions for select using (exists (select 1 from public.accounts where accounts.id = transactions.account_id and accounts.user_id = auth.uid()));
create policy "Users manage their transfers" on public.transfers for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
