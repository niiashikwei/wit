-- Initial schema for the accounts service
CREATE SCHEMA IF NOT EXISTS app;

CREATE TABLE public.users (
    id bigserial PRIMARY KEY,
    email varchar(255) NOT NULL UNIQUE,
    display_name text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    is_admin boolean DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.orders (
    id bigserial PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
    total_cents integer NOT NULL CHECK (total_cents >= 0),
    status text NOT NULL DEFAULT 'pending',
    placed_at timestamptz
);

CREATE UNIQUE INDEX users_email_lower_idx ON public.users (lower(email));
CREATE INDEX CONCURRENTLY IF NOT EXISTS orders_user_id_idx ON public.orders USING btree (user_id, placed_at DESC);
