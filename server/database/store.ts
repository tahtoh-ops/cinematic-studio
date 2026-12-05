import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AgentTaskRun,
  FilmProject,
  ProviderId,
  RenderJob,
  SkillManifest,
  UserRole,
} from '../../shared/contracts/studio.ts';
import {
  BUILT_IN_SKILLS,
  DEFAULT_RATE_CARD,
  createAntikytheraDemoProject,
} from './seedData.ts';

const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const DB_PATH = path.join(DATA_DIR, 'studio.db');

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      uid TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'MEMBER',
      timezone TEXT NOT NULL DEFAULT 'UTC',
      preferred_provider TEXT NOT NULL DEFAULT 'gemini',
      preferred_model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS encrypted_credentials (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      label TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      model_id TEXT NOT NULL,
      auth_type TEXT NOT NULL DEFAULT 'bearer',
      capabilities_json TEXT NOT NULL DEFAULT '["text"]',
      custom_headers_json TEXT NOT NULL DEFAULT '{}',
      ciphertext TEXT NOT NULL,
      iv TEXT NOT NULL,
      auth_tag TEXT NOT NULL,
      masked_suffix TEXT NOT NULL,
      last_tested_at TEXT,
      last_test_ok INTEGER,
      last_test_message TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, provider_id, label)
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      owner_email TEXT NOT NULL,
      title TEXT NOT NULL,
      status TEXT NOT NULL,
      active_version_id TEXT NOT NULL,
      data_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS credit_policies (
      id TEXT PRIMARY KEY,
      daily_limit REAL NOT NULL,
      weekly_limit REAL NOT NULL,
      reset_hour_utc INTEGER NOT NULL DEFAULT 0,
      max_render_credits REAL NOT NULL DEFAULT 40,
      max_image_ops INTEGER NOT NULL DEFAULT 15,
      max_video_sec INTEGER NOT NULL DEFAULT 300,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS model_rate_card (
      provider_id TEXT NOT NULL,
      model_id TEXT NOT NULL,
      display_name TEXT NOT NULL,
      pricing_unit TEXT NOT NULL,
      input_rate_usd REAL NOT NULL,
      output_rate_usd REAL NOT NULL,
      credit_weight REAL NOT NULL,
      is_estimate INTEGER NOT NULL DEFAULT 1,
      pricing_source TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (provider_id, model_id)
    );

    CREATE TABLE IF NOT EXISTS credit_ledger (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      project_id TEXT,
      task_type TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      model_id TEXT NOT NULL,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      estimated_cost_usd REAL NOT NULL DEFAULT 0,
      is_cost_estimate INTEGER NOT NULL DEFAULT 1,
      credits_reserved REAL NOT NULL,
      credits_final REAL NOT NULL,
      status TEXT NOT NULL,
      note TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      agent_name TEXT NOT NULL,
      task_type TEXT NOT NULL,
      status TEXT NOT NULL,
      data_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS render_jobs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      version_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      engine TEXT NOT NULL,
      status TEXT NOT NULL,
      progress REAL NOT NULL DEFAULT 0,
      data_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS skills (
      id TEXT PRIMARY KEY,
      data_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS model_router_prefs (
      user_id TEXT NOT NULL,
      task_type TEXT NOT NULL,
      primary_provider TEXT NOT NULL,
      primary_model TEXT NOT NULL,
      secondary_provider TEXT,
      secondary_model TEXT,
      fallback_provider TEXT,
      fallback_model TEXT,
      max_task_budget REAL NOT NULL DEFAULT 25,
      priority TEXT NOT NULL DEFAULT 'quality',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, task_type)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      action TEXT NOT NULL,
      resource TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  seedInitialData(db);
  dbInstance = db;
  return db;
}

function seedInitialData(db: DatabaseSync): void {
  const now = new Date().toISOString();

  // Seed default credit policy
  const policyExists = db.prepare('SELECT id FROM credit_policies WHERE id = ?').get('default');
  if (!policyExists) {
    db.prepare(
      'INSERT INTO credit_policies (id, daily_limit, weekly_limit, reset_hour_utc, max_render_credits, max_image_ops, max_video_sec, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('default', 100, 500, 0, 40, 15, 300, now);
  }

  // Seed rate card
  const upsertRate = db.prepare(`
    INSERT OR IGNORE INTO model_rate_card
    (provider_id, model_id, display_name, pricing_unit, input_rate_usd, output_rate_usd, credit_weight, is_estimate, pricing_source, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const row of DEFAULT_RATE_CARD) {
    upsertRate.run(
      row.provider_id,
      row.model_id,
      row.display_name,
      row.pricing_unit,
      row.input_rate_usd,
      row.output_rate_usd,
      row.credit_weight,
      row.is_estimate,
      row.pricing_source,
      now
    );
  }

  // Seed skills
  const insertSkill = db.prepare('INSERT OR IGNORE INTO skills (id, data_json, updated_at) VALUES (?, ?, ?)');
  for (const skill of BUILT_IN_SKILLS) {
    insertSkill.run(skill.id, JSON.stringify(skill), now);
  }

  // Seed demo Antikythera project
  const demoProject = createAntikytheraDemoProject();
  const demoExists = db.prepare('SELECT id FROM projects WHERE id = ?').get(demoProject.id);
  if (!demoExists) {
    db.prepare(
      'INSERT INTO projects (id, owner_id, owner_email, title, status, active_version_id, data_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      demoProject.id,
      demoProject.ownerId,
      demoProject.ownerEmail,
      demoProject.title,
      demoProject.status,
      demoProject.activeVersionId,
      JSON.stringify(demoProject),
      demoProject.createdAt,
      demoProject.updatedAt
    );
  }
}

export interface StoredUserRow {
  uid: string;
  email: string;
  display_name: string;
  role: UserRole;
  timezone: string;
  preferred_provider: ProviderId;
  preferred_model: string;
  created_at: string;
  updated_at: string;
}

export function getUserById(uid: string): StoredUserRow | undefined {
  return getDb().prepare('SELECT * FROM users WHERE uid = ?').get(uid) as StoredUserRow | undefined;
}

export function upsertUser(input: { uid: string; email: string; displayName: string; role: UserRole }): StoredUserRow {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = getUserById(input.uid);
  if (!existing) {
    db.prepare(
      'INSERT INTO users (uid, email, display_name, role, timezone, preferred_provider, preferred_model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(input.uid, input.email, input.displayName, input.role, 'UTC', 'gemini', 'gemini-4-hydrogen', now, now);
  } else {
    db.prepare(
      'UPDATE users SET email = ?, display_name = ?, role = ?, updated_at = ? WHERE uid = ?'
    ).run(input.email, input.displayName, input.role, now, input.uid);
  }
  return getUserById(input.uid)!;
}

export function listAllUsers(): StoredUserRow[] {
  return getDb().prepare('SELECT * FROM users ORDER BY created_at DESC LIMIT 200').all() as unknown as StoredUserRow[];
}

export function updateUserRole(uid: string, role: UserRole): void {
  getDb()
    .prepare('UPDATE users SET role = ?, updated_at = ? WHERE uid = ?')
    .run(role, new Date().toISOString(), uid);
}

export function updateUserPreferences(uid: string, prefs: { timezone?: string; preferredProvider?: ProviderId; preferredModel?: string }): void {
  const user = getUserById(uid);
  if (!user) return;
  getDb()
    .prepare('UPDATE users SET timezone = ?, preferred_provider = ?, preferred_model = ?, updated_at = ? WHERE uid = ?')
    .run(
      prefs.timezone ?? user.timezone,
      prefs.preferredProvider ?? user.preferred_provider,
      prefs.preferredModel ?? user.preferred_model,
      new Date().toISOString(),
      uid
    );
}

export function listProjectsForUser(uid: string, role: UserRole): FilmProject[] {
  const db = getDb();
  const rows =
    role === 'OWNER' || role === 'ADMIN'
      ? (db.prepare('SELECT data_json FROM projects ORDER BY updated_at DESC LIMIT 100').all() as { data_json: string }[])
      : (db
          .prepare('SELECT data_json FROM projects WHERE owner_id = ? OR id = ? ORDER BY updated_at DESC LIMIT 100')
          .all(uid, 'proj-antikythera-mechanism') as { data_json: string }[]);
  return rows.map((r) => JSON.parse(r.data_json) as FilmProject);
}

export function getProjectById(projectId: string): FilmProject | null {
  const row = getDb().prepare('SELECT data_json FROM projects WHERE id = ?').get(projectId) as { data_json: string } | undefined;
  return row ? (JSON.parse(row.data_json) as FilmProject) : null;
}

export function saveProject(project: FilmProject): FilmProject {
  const db = getDb();
  const now = new Date().toISOString();
  const updated: FilmProject = { ...project, updatedAt: now };
  db.prepare(`
    INSERT INTO projects (id, owner_id, owner_email, title, status, active_version_id, data_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title,
      status = excluded.status,
      active_version_id = excluded.active_version_id,
      data_json = excluded.data_json,
      updated_at = excluded.updated_at
  `).run(
    updated.id,
    updated.ownerId,
    updated.ownerEmail,
    updated.title,
    updated.status,
    updated.activeVersionId,
    JSON.stringify(updated),
    updated.createdAt,
    updated.updatedAt
  );
  return updated;
}

export function deleteProjectById(projectId: string): void {
  getDb().prepare('DELETE FROM projects WHERE id = ?').run(projectId);
}

export function listSkills(): SkillManifest[] {
  const rows = getDb().prepare('SELECT data_json FROM skills ORDER BY id ASC').all() as { data_json: string }[];
  return rows.map((r) => JSON.parse(r.data_json) as SkillManifest);
}

export function upsertSkill(skill: SkillManifest): SkillManifest {
  getDb()
    .prepare('INSERT INTO skills (id, data_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at')
    .run(skill.id, JSON.stringify(skill), new Date().toISOString());
  return skill;
}

export function saveRenderJob(job: RenderJob): RenderJob {
  getDb()
    .prepare(`
      INSERT INTO render_jobs (id, project_id, version_id, user_id, engine, status, progress, data_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        status = excluded.status,
        progress = excluded.progress,
        data_json = excluded.data_json,
        updated_at = excluded.updated_at
    `)
    .run(job.id, job.projectId, job.versionId, job.userId, job.engine, job.status, job.progress, JSON.stringify(job), job.createdAt, job.updatedAt);
  return job;
}

export function getRenderJob(jobId: string): RenderJob | null {
  const row = getDb().prepare('SELECT data_json FROM render_jobs WHERE id = ?').get(jobId) as { data_json: string } | undefined;
  return row ? (JSON.parse(row.data_json) as RenderJob) : null;
}

export function listRenderJobs(userId?: string, role?: UserRole): RenderJob[] {
  const db = getDb();
  const rows =
    !userId || role === 'OWNER' || role === 'ADMIN'
      ? (db.prepare('SELECT data_json FROM render_jobs ORDER BY created_at DESC LIMIT 50').all() as { data_json: string }[])
      : (db.prepare('SELECT data_json FROM render_jobs WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').all(userId) as { data_json: string }[]);
  return rows.map((r) => JSON.parse(r.data_json) as RenderJob);
}

export function saveAgentRun(run: AgentTaskRun): AgentTaskRun {
  const now = new Date().toISOString();
  getDb()
    .prepare(`
      INSERT INTO agent_runs (id, project_id, user_id, agent_name, task_type, status, data_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        status = excluded.status,
        data_json = excluded.data_json,
        updated_at = excluded.updated_at
    `)
    .run(run.id, run.projectId, 'system', run.agentName, run.taskType, run.status, JSON.stringify(run), run.startedAt, now);
  return run;
}

export function listAgentRuns(projectId?: string): AgentTaskRun[] {
  const db = getDb();
  const rows = projectId
    ? (db.prepare('SELECT data_json FROM agent_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 50').all(projectId) as { data_json: string }[])
    : (db.prepare('SELECT data_json FROM agent_runs ORDER BY created_at DESC LIMIT 50').all() as { data_json: string }[]);
  return rows.map((r) => JSON.parse(r.data_json) as AgentTaskRun);
}

export function writeAuditLog(userId: string, action: string, resource: string, detail: string): void {
  const id = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  getDb()
    .prepare('INSERT INTO audit_logs (id, user_id, action, resource, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, userId, action, resource, detail, new Date().toISOString());
}

export function listAuditLogs(limit = 50): Array<{ id: string; user_id: string; action: string; resource: string; detail: string; created_at: string }> {
  return getDb()
    .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?')
    .all(limit) as unknown as Array<{ id: string; user_id: string; action: string; resource: string; detail: string; created_at: string }>;
}
