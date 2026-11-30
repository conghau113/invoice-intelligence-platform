ALTER TABLE "a" ADD COLUMN "y" text;--> statement-breakpoint
ALTER TABLE "a" ADD COLUMN "z" integer DEFAULT 0 NOT NULL;
CREATE INDEX "a_y" ON "a" ("y");
-- a comment that says RENAME is not a statement
