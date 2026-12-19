import type { FastifyPluginAsync } from 'fastify';
import { db } from '../db/index';
import { delivery, innings } from '../db/schema/index';
import { resolveStrikerRotation, scoringEngine } from '../engine/scoring-engine';
import { eq, and, desc } from 'drizzle-orm';
import type { DeliveryInput } from '@cricket/shared';
import { requireAuth, requireRole } from '../middleware/auth';
import { validateBody, recordDeliverySchema } from '../middleware/validation';
import {
  orchestrateDeliveryRecorded,
  orchestrateDeliveryUndone,
} from '../services/scoring-orchestrator';

/**
 * Delivery routes — context.md section 6.1
 *
 * POST   /api/matches/:id/deliveries         — submit ball
 * PATCH  /api/matches/:id/deliveries/:ballId — correct a past delivery (creates override)
 * DELETE /api/matches/:id/deliveries/last     — undo last ball (marks as overridden)
 */
export const deliveryRoutes: FastifyPluginAsync = async (app) => {
  // Submit a ball — context.md section 6.1
  app.post<{
    Params: { id: string };
    Body: Omit<DeliveryInput, 'matchId'> & { client_id?: string; expected_stack_pos?: number };
  }>('/:id/deliveries', { preHandler: [requireAuth, requireRole('scorer', 'admin'), validateBody(recordDeliverySchema)] }, async (req, reply) => {
    const validated = (req as any).validated ?? req.body;
    const input: DeliveryInput = {
      matchId: req.params.id,
      inningsNum: validated.innings_num,
      bowlerId: validated.bowler_id,
      strikerId: validated.striker_id,
      nonStrikerId: validated.non_striker_id,
      runsBatsman: validated.runs_batsman,
      runsExtras: validated.runs_extras,
      extraType: validated.extra_type,
      isWicket: validated.is_wicket ?? false,
      wicketType: validated.wicket_type,
      dismissedId: validated.dismissed_player_id,
      fielderIds: validated.fielder_id ? [validated.fielder_id] : [],
      shotType: validated.shot_type,
    };

    // Idempotency must run before innings/stack guards. A retry of a ball that
    // already landed — including the ball that ended the innings — has to
    // return the stored delivery instead of 400/409.
    if (req.body.client_id) {
      const existingDelivery = await db.query.delivery.findFirst({
        where: eq(delivery.clientId, req.body.client_id),
      });
      if (existingDelivery) {
        const isLegal = existingDelivery.extraType !== 'wide' && existingDelivery.extraType !== 'noball';
        const overCompleted = !existingDelivery.isDeadBall
          && isLegal
          && existingDelivery.inningsOvers.endsWith('.0')
          && existingDelivery.inningsOvers !== '0.0';
        const crease = existingDelivery.isDeadBall
          ? { newStrikerId: existingDelivery.strikerId, newNonStrikerId: existingDelivery.nonStrikerId }
          : resolveStrikerRotation(
            existingDelivery.strikerId,
            existingDelivery.nonStrikerId,
            existingDelivery.runsBatsman,
            existingDelivery.extraType === 'wide',
            isLegal,
            overCompleted,
            existingDelivery.isWicket,
            existingDelivery.dismissedId,
          );

        return reply.status(200).send({
          delivery: existingDelivery,
          commentary: null,
          overCompleted,
          inningsCompleted: false,
          matchCompleted: false,
          newStrikerId: crease.newStrikerId,
          newNonStrikerId: crease.newNonStrikerId,
          scorecardSnapshot: {
            innings_score: existingDelivery.inningsScore,
            innings_wickets: existingDelivery.inningsWickets,
            innings_overs: existingDelivery.inningsOvers,
            run_rate: parseFloat(existingDelivery.runRate),
          },
          idempotent: true,
        });
      }
    }

    // Guard: reject deliveries if innings is already completed
    const liveInnings = await db.query.innings.findFirst({
      where: and(eq(innings.matchId, req.params.id), eq(innings.status, 'in_progress')),
    });
    if (!liveInnings) {
      return reply.status(400).send({
        error: { code: 'INNINGS_COMPLETED', message: 'No active innings — innings is already completed or not started' },
      });
    }

    // Sync conflict detection (context.md section 5.10) — check undo_stack_pos if provided
    if (req.body.expected_stack_pos !== undefined) {
      const latestDelivery = await db.query.delivery.findFirst({
        where: and(eq(delivery.matchId, req.params.id), eq(delivery.isOverridden, false)),
        orderBy: [desc(delivery.undoStackPos)],
      });
      const currentPos = latestDelivery?.undoStackPos ?? 0;

      if (currentPos !== req.body.expected_stack_pos) {
        const liveInnings = await db.query.innings.findFirst({
          where: and(eq(innings.matchId, req.params.id), eq(innings.status, 'in_progress')),
        });
        return reply.status(409).send({
          error: {
            code: 'SYNC_CONFLICT',
            message: 'Delivery conflicts with server state',
            details: {
              conflict_type: 'stack_position_mismatch',
              server_state: {
                current_undo_stack_pos: currentPos,
                innings_status: liveInnings?.status ?? 'unknown',
                innings_score: liveInnings?.totalRuns ?? 0,
                innings_wickets: liveInnings?.totalWickets ?? 0,
                innings_overs: liveInnings?.totalOvers ?? '0.0',
                last_delivery_id: latestDelivery?.id ?? null,
              },
            },
          },
          status: 409,
        });
      }
    }

    // Capture pre-delivery innings score for milestone threshold detection
    const preDeliveryInningsScore = liveInnings.totalRuns ?? 0;

    let result;
    try {
      result = await scoringEngine.recordDelivery(input, req.body.client_id);
    } catch (err: any) {
      if (err.message?.startsWith('VALIDATION_ERROR:')) {
        return reply.status(400).send({
          error: { code: 'VALIDATION_ERROR', message: err.message.replace('VALIDATION_ERROR: ', '') },
          status: 400,
        });
      }
      throw err;
    }

    orchestrateDeliveryRecorded(req.params.id, result, {
      inningsNum: input.inningsNum,
      preInningsScore: preDeliveryInningsScore,
      targetScore: liveInnings.targetScore,
      preDeliveryTotalWickets: liveInnings.totalWickets ?? 0,
    });

    return reply.status(201).send({
      delivery: result.delivery,
      commentary: result.commentary,
      overCompleted: result.overCompleted,
      inningsCompleted: result.inningsCompleted,
      matchCompleted: result.matchCompleted,
      newStrikerId: result.newStrikerId,
      newNonStrikerId: result.newNonStrikerId,
      scorecardSnapshot: result.scorecardSnapshot,
      powerplay: result.scorecardSnapshot.powerplay,
    });
  });

  // Get deliveries — supports filtering by innings
  app.get<{
    Params: { id: string };
    Querystring: { innings_num?: string };
  }>('/:id/deliveries', async (req) => {
    const conditions = [eq(delivery.matchId, req.params.id), eq(delivery.isOverridden, false)];

    return db.query.delivery.findMany({
      where: and(...conditions),
      orderBy: [desc(delivery.undoStackPos)],
    });
  });

  // Undo last ball — context.md: marks as overridden (immutable, never deletes)
  app.delete<{
    Params: { id: string };
    Body: { inningsId: string };
  }>('/:id/deliveries/last', { preHandler: [requireAuth, requireRole('scorer', 'admin')] }, async (req, reply) => {
    const result = await scoringEngine.undoLastBall(req.params.id, req.body.inningsId);

    if (!result.success) {
      return reply.status(404).send({ error: 'No delivery to undo' });
    }

    orchestrateDeliveryUndone(req.params.id, result.overriddenId!);

    return { success: true, overriddenDeliveryId: result.overriddenId };
  });

  // Correct a past delivery — creates override record (immutable)
  app.patch<{
    Params: { id: string; ballId: string };
    Body: Partial<DeliveryInput>;
  }>('/:id/deliveries/:ballId', { preHandler: [requireAuth, requireRole('scorer', 'admin')] }, async (req, reply) => {
    const result = await scoringEngine.correctDelivery(req.params.ballId, req.body);

    if (!result.success) {
      return reply.status(404).send({ error: 'Delivery not found' });
    }

    return { success: true, newDeliveryId: result.newDeliveryId };
  });

  // Batch undo — disabled until scoring engine supports it
  app.delete<{
    Params: { id: string };
    Querystring: { from_stack_pos: string; inningsId: string };
  }>('/:id/deliveries/batch', { preHandler: [requireAuth, requireRole('scorer', 'admin')] }, async (_req, reply) => {
    return reply.status(501).send({
      error: { code: 'NOT_IMPLEMENTED', message: 'Batch undo is disabled pending engine support' },
    });
  });
};
