DELETE FROM "audit_logs" WHERE "created_at" < now() - interval '1 year';
