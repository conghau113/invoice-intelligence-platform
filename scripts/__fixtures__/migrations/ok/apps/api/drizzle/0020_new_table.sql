CREATE TABLE "fresh" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"label" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "fresh" ADD CONSTRAINT "fresh_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id");--> statement-breakpoint
CREATE UNIQUE INDEX "fresh_label" ON "fresh" ("tenant_id", "label");
-- Expand steps on existing tables: a permissive policy, an enum value, a backfill.
CREATE POLICY "a_read" ON "a" FOR SELECT USING (true);
ALTER TYPE "status" ADD VALUE 'archived';
UPDATE "a" SET "y" = 'n/a' WHERE "y" IS NULL;
-- A DO block whose body has semicolons is one statement.
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'x') THEN
    CREATE ROLE x NOLOGIN;
  END IF;
END $$;
