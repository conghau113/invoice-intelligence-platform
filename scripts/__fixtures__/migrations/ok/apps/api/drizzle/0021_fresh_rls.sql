-- The table from the file right before: no running code knows it yet.
ALTER TABLE "fresh" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "fresh" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "fresh_tenant" ON "fresh" AS RESTRICTIVE USING ("tenant_id" = app_current_tenant());
