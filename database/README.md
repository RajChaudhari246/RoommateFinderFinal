# Roommate Finder - Database Documentation

## Database Architecture
The application uses **Supabase PostgreSQL (15+)** via the official `pg` connection pool with relational integrity, foreign key constraints, unique indexes, check constraints, and persistent Express session storage (`connect-pg-simple`).

### Schema Entity Relationship
```
+--------------------+            +------------------------+
|      users         | 1        1 |       profiles         |
+--------------------+------------+------------------------+
| id (PK, IDENTITY)  |            | id (PK, IDENTITY)      |
| full_name          |            | user_id (FK -> users)  |
| email (UNIQUE)     |            | min_budget, max_budget |
| password_hash      |            | city, location, gender |
| account_status     |            | food, smoking, sleep   |
| role               |            | security_*, is_complete|
+--------------------+            +------------------------+
         | 1                                 |
         |                                   |
         | 1                                 |
+--------------------+            +------------------------+
|    preferences     |            |       interests        |
+--------------------+            +------------------------+
| id (PK, IDENTITY)  |            | id (PK, IDENTITY)      |
| user_id (FK)       |            | sender_user_id (FK)    |
| preferred_gender   |            | receiver_user_id (FK)  |
| preferred_location |            | status (pending, etc.) |
| min/max budget     |            | message                |
| food, smoking, etc.|            +------------------------+
+--------------------+

+--------------------+
|     sessions       |
+--------------------+
| sid (PK)           |
| sess (JSON)        |
| expire (TIMESTAMP) |
+--------------------+
```

## How to Initialize

1. Create a `.env` file from `.env.example`:
   ```bash
   cp .env.example .env
   ```
2. Set `DATABASE_URL` to your Supabase PostgreSQL connection string (direct or pooler).
3. Run the automated database migration initializer:
   ```bash
   npm run db:init
   ```
4. Optionally migrate preserved records from the legacy `database/roommate.sqlite` backup (requires Node 22.5+):
   ```bash
   npm run db:migrate-sqlite
   ```
5. Or seed development demo profiles (non-production only):
   ```bash
   npm run db:seed
   ```
6. Inspect current PostgreSQL table contents:
   ```bash
   npm run db:view
   ```

## Manual SQL Execution (Supabase SQL Editor or `psql`)
Run the ordered migration files in `database/migrations/` (or `database/schema.sql`):
1. `database/migrations/001_initial_schema.sql`
2. `database/migrations/002_sessions_table.sql`
3. Optional dev seed: `database/seed.sql`
