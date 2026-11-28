-- AlterTable: Add registration_no and status to students
ALTER TABLE "students" ADD COLUMN IF NOT EXISTS "registration_no" TEXT;
ALTER TABLE "students" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'active';

-- AlterTable: Add avatar_url to users
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "avatar_url" TEXT;

-- CreateIndex: Unique index on registration_no (partial, allowing nulls)
CREATE UNIQUE INDEX IF NOT EXISTS "idx_students_registration_no" ON "students"("registration_no") WHERE "registration_no" IS NOT NULL;

-- CreateIndex: Index on student status for filtering
CREATE INDEX IF NOT EXISTS "idx_students_status" ON "students"("status");

-- CreateIndex: Index on announcements by department and semester
CREATE INDEX IF NOT EXISTS "idx_announcements_department_id" ON "announcements"("department_id");
CREATE INDEX IF NOT EXISTS "idx_announcements_semester" ON "announcements"("semester");

-- CreateIndex: Index on community posts by created_at
CREATE INDEX IF NOT EXISTS "idx_community_posts_created_at" ON "community_posts"("created_at" DESC);
