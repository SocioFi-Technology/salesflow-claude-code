-- AlterEnum: Add ACCOUNT value to RelatedType
-- PostgreSQL ADD VALUE is transactional and idempotent when guarded
ALTER TYPE "RelatedType" ADD VALUE IF NOT EXISTS 'ACCOUNT';
