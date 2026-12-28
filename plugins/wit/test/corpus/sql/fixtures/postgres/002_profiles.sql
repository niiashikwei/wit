BEGIN;

CREATE TABLE "Profiles" (
    "Id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    "UserId" bigint NOT NULL,
    bio text,
    tags text[] NOT NULL DEFAULT '{}',
    "avatar_url" character varying(2048),
    CONSTRAINT profiles_user_fk FOREIGN KEY ("UserId") REFERENCES public.users (id)
);

ALTER TABLE public.users ADD COLUMN last_login_at timestamptz;
ALTER TABLE public.users
    ADD COLUMN locale varchar(16) DEFAULT 'en',
    DROP COLUMN is_admin;
ALTER TABLE public.orders RENAME COLUMN total_cents TO amount_cents;
ALTER TABLE IF EXISTS public.orders RENAME TO purchases;

COMMIT;
