import crypto from 'node:crypto';
import type { CreditDashboardState, CreditLedgerEntry } from '../../shared/contracts/studio.ts';
import { getDb } from '../database/store.ts';

export interface CreditPolicy {
  id: string;
  daily_limit: number;
  weekly_limit: number;
  reset_hour_utc: number;
  max_render_credits: number;
  max_image_ops: number;
  max_video_sec: number;
  updated_at: string;
}

export interface RateCardRow {
  provider_id: string;
  model_id: string;
  display_name: string;
  pricing_unit: string;
  input_rate_usd: number;
  output_rate_usd: number;
  credit_weight: number;
  is_estimate: number;
  pricing_source: string;
  updated_at: string;
}

export function getCreditPolicy(): CreditPolicy {
  return getDb().prepare('SELECT * FROM credit_policies WHERE id = ?').get('default') as unknown as CreditPolicy;
}

export function updateCreditPolicy(patch: Partial<Omit<CreditPolicy, 'id' | 'updated_at'>>): CreditPolicy {
  const current = getCreditPolicy();
  const next = {
    daily_limit: patch.daily_limit ?? current.daily_limit,
    weekly_limit: patch.weekly_limit ?? current.weekly_limit,
    reset_hour_utc: patch.reset_hour_utc ?? current.reset_hour_utc,
    max_render_credits: patch.max_render_credits ?? current.max_render_credits,
    max_image_ops: patch.max_image_ops ?? current.max_image_ops,
    max_video_sec: patch.max_video_sec ?? current.max_video_sec,
    updated_at: new Date().toISOString(),
  };
  getDb()
    .prepare(
      'UPDATE credit_policies SET daily_limit = ?, weekly_limit = ?, reset_hour_utc = ?, max_render_credits = ?, max_image_ops = ?, max_video_sec = ?, updated_at = ? WHERE id = ?'
    )
    .run(
      next.daily_limit,
      next.weekly_limit,
      next.reset_hour_utc,
      next.max_render_credits,
      next.max_image_ops,
      next.max_video_sec,
      next.updated_at,
      'default'
    );
  return getCreditPolicy();
}

export function listRateCard(): RateCardRow[] {
  return getDb().prepare('SELECT * FROM model_rate_card ORDER BY provider_id, credit_weight').all() as unknown as RateCardRow[];
}

export function upsertRateCardEntry(entry: Omit<RateCardRow, 'updated_at'>): RateCardRow {
  const now = new Date().toISOString();
  getDb()
    .prepare(`
      INSERT INTO model_rate_card
      (provider_id, model_id, display_name, pricing_unit, input_rate_usd, output_rate_usd, credit_weight, is_estimate, pricing_source, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(provider_id, model_id) DO UPDATE SET
        display_name = excluded.display_name,
        pricing_unit = excluded.pricing_unit,
        input_rate_usd = excluded.input_rate_usd,
        output_rate_usd = excluded.output_rate_usd,
        credit_weight = excluded.credit_weight,
        is_estimate = excluded.is_estimate,
        pricing_source = excluded.pricing_source,
        updated_at = excluded.updated_at
    `)
    .run(
      entry.provider_id,
      entry.model_id,
      entry.display_name,
      entry.pricing_unit,
      entry.input_rate_usd,
      entry.output_rate_usd,
      entry.credit_weight,
      entry.is_estimate,
      entry.pricing_source,
      now
    );
  return getDb()
    .prepare('SELECT * FROM model_rate_card WHERE provider_id = ? AND model_id = ?')
    .get(entry.provider_id, entry.model_id) as unknown as RateCardRow;
}

export function getWindowBoundsUtc(now = new Date(), resetHourUtc = 0) {
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), resetHourUtc, 0, 0, 0));
  if (now < dayStart) {
    dayStart.setUTCDate(dayStart.getUTCDate() - 1);
  }
  const nextDayReset = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

  // Monday-based UTC week
  const utcDay = dayStart.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = utcDay === 0 ? 6 : utcDay - 1;
  const weekStart = new Date(dayStart.getTime() - diffToMonday * 24 * 60 * 60 * 1000);
  const nextWeekReset = new Date(weekStart.getTime() + 7 * 24 * 60 * 60 * 1000);

  return {
    dayStartIso: dayStart.toISOString(),
    nextDayResetIso: nextDayReset.toISOString(),
    weekStartIso: weekStart.toISOString(),
    nextWeekResetIso: nextWeekReset.toISOString(),
  };
}

export function getModelCreditWeight(providerId: string, modelId: string): number {
  const row = getDb()
    .prepare('SELECT credit_weight FROM model_rate_card WHERE provider_id = ? AND model_id = ?')
    .get(providerId, modelId) as { credit_weight: number } | undefined;
  return row?.credit_weight ?? 1.5;
}

export function reserveCredits(params: {
  userId: string;
  projectId?: string;
  taskType: string;
  providerId: string;
  modelId: string;
  estimatedCredits: number;
  note: string;
}): { reservationId: string } {
  const db = getDb();
  const now = new Date();
  const policy = getCreditPolicy();
  const { dayStartIso, weekStartIso } = getWindowBoundsUtc(now, policy.reset_hour_utc);
  const reservationId = `crd_${crypto.randomUUID()}`;
  const amount = Math.max(0.1, Number(params.estimatedCredits.toFixed(2)));

  db.exec('BEGIN IMMEDIATE');
  try {
    const dailyRow = db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN status = 'reserved' THEN credits_reserved ELSE credits_final END), 0) AS used
         FROM credit_ledger WHERE user_id = ? AND status != 'refunded' AND created_at >= ?`
      )
      .get(params.userId, dayStartIso) as { used: number };

    const weeklyRow = db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN status = 'reserved' THEN credits_reserved ELSE credits_final END), 0) AS used
         FROM credit_ledger WHERE user_id = ? AND status != 'refunded' AND created_at >= ?`
      )
      .get(params.userId, weekStartIso) as { used: number };

    const dailyUsed = Number(dailyRow.used || 0);
    const weeklyUsed = Number(weeklyRow.used || 0);

    if (dailyUsed + amount > policy.daily_limit) {
      throw new Error(
        `Daily internal credit quota exceeded (${dailyUsed.toFixed(1)}/${policy.daily_limit} used; requested ${amount}).`
      );
    }
    if (weeklyUsed + amount > policy.weekly_limit) {
      throw new Error(
        `Weekly internal credit quota exceeded (${weeklyUsed.toFixed(1)}/${policy.weekly_limit} used; requested ${amount}).`
      );
    }

    db.prepare(`
      INSERT INTO credit_ledger
      (id, user_id, project_id, task_type, provider_id, model_id, input_tokens, output_tokens, estimated_cost_usd, is_cost_estimate, credits_reserved, credits_final, status, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 1, ?, ?, 'reserved', ?, ?)
    `).run(
      reservationId,
      params.userId,
      params.projectId ?? null,
      params.taskType,
      params.providerId,
      params.modelId,
      amount,
      amount,
      params.note,
      now.toISOString()
    );

    db.exec('COMMIT');
    return { reservationId };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function settleCredits(
  reservationId: string,
  actual: {
    creditsFinal: number;
    inputTokens?: number;
    outputTokens?: number;
    estimatedCostUsd?: number;
    isCostEstimate?: boolean;
    note?: string;
  }
): void {
  const db = getDb();
  const row = db.prepare('SELECT credits_reserved, note FROM credit_ledger WHERE id = ?').get(reservationId) as
    | { credits_reserved: number; note: string }
    | undefined;
  if (!row) return;

  const finalCredits = Math.min(row.credits_reserved, Math.max(0, Number(actual.creditsFinal.toFixed(2))));
  db.prepare(`
    UPDATE credit_ledger
    SET credits_final = ?, input_tokens = ?, output_tokens = ?, estimated_cost_usd = ?, is_cost_estimate = ?, status = 'settled', note = ?
    WHERE id = ?
  `).run(
    finalCredits,
    actual.inputTokens ?? 0,
    actual.outputTokens ?? 0,
    Number((actual.estimatedCostUsd ?? 0).toFixed(6)),
    actual.isCostEstimate === false ? 0 : 1,
    actual.note ?? row.note,
    reservationId
  );
}

export function refundCredits(reservationId: string, reason: string): void {
  getDb()
    .prepare(`UPDATE credit_ledger SET credits_final = 0, status = 'refunded', note = ? WHERE id = ?`)
    .run(`Refunded: ${reason}`, reservationId);
}

export function getCreditDashboard(userId: string): CreditDashboardState {
  const db = getDb();
  const policy = getCreditPolicy();
  const bounds = getWindowBoundsUtc(new Date(), policy.reset_hour_utc);

  const dailyRow = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN status = 'reserved' THEN credits_reserved ELSE credits_final END), 0) AS used
       FROM credit_ledger WHERE user_id = ? AND status != 'refunded' AND created_at >= ?`
    )
    .get(userId, bounds.dayStartIso) as { used: number };

  const weeklyRow = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN status = 'reserved' THEN credits_reserved ELSE credits_final END), 0) AS used
       FROM credit_ledger WHERE user_id = ? AND status != 'refunded' AND created_at >= ?`
    )
    .get(userId, bounds.weekStartIso) as { used: number };

  const ledgerRows = db
    .prepare('SELECT * FROM credit_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 60')
    .all(userId) as unknown as Array<{
    id: string;
    user_id: string;
    project_id: string | null;
    task_type: string;
    provider_id: string;
    model_id: string;
    input_tokens: number;
    output_tokens: number;
    estimated_cost_usd: number;
    is_cost_estimate: number;
    credits_reserved: number;
    credits_final: number;
    status: 'reserved' | 'settled' | 'refunded';
    note: string;
    created_at: string;
  }>;

  const dailyUsed = Number((dailyRow.used || 0).toFixed(2));
  const weeklyUsed = Number((weeklyRow.used || 0).toFixed(2));

  const ledger: CreditLedgerEntry[] = ledgerRows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    projectId: r.project_id ?? undefined,
    taskType: r.task_type,
    providerId: r.provider_id,
    modelId: r.model_id,
    inputTokens: r.input_tokens,
    outputTokens: r.output_tokens,
    estimatedProviderCostUsd: r.estimated_cost_usd,
    isCostEstimate: Boolean(r.is_cost_estimate),
    creditsReserved: r.credits_reserved,
    creditsFinal: r.credits_final,
    status: r.status,
    createdAt: r.created_at,
    note: r.note,
  }));

  return {
    dailyAllowance: policy.daily_limit,
    dailyUsed,
    dailyRemaining: Math.max(0, Number((policy.daily_limit - dailyUsed).toFixed(2))),
    dailyResetUtc: bounds.nextDayResetIso,
    weeklyAllowance: policy.weekly_limit,
    weeklyUsed,
    weeklyRemaining: Math.max(0, Number((policy.weekly_limit - weeklyUsed).toFixed(2))),
    weeklyResetUtc: bounds.nextWeekResetIso,
    ledger,
  };
}
