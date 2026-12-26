import type { BallDTO } from "@krikbuzz/shared";
import { getLLMProvider } from "../ai/llmProvider";
import { validateGroundedNumbers } from "../ai/numberGuard";
import { prisma } from "../db";
import { getWsHub } from "../ws/hub";

export function templateCommentary(ball: BallDTO): string {
  const overLabel = `${ball.over - 1}.${ball.ballInOver}`;
  if (ball.isWicket) {
    const how = ball.dismissalType ? ball.dismissalType.replace("_", " ") : "out";
    return `${overLabel} WICKET! ${ball.striker} is ${how} off ${ball.bowler}.`;
  }
  if (ball.extrasType === "wide") {
    return `${overLabel} Wide ball from ${ball.bowler}, ${ball.extrasRuns} extra run${ball.extrasRuns === 1 ? "" : "s"}.`;
  }
  if (ball.extrasType === "no_ball") {
    return ball.runsOffBat > 0
      ? `${overLabel} No-ball from ${ball.bowler}! ${ball.striker} scores ${ball.runsOffBat} off the bat (${ball.totalRuns} total).`
      : `${overLabel} No-ball from ${ball.bowler}, ${ball.extrasRuns} extra run.`;
  }
  if (ball.extrasType === "bye") {
    return `${overLabel} ${ball.extrasRuns} bye${ball.extrasRuns === 1 ? "" : "s"} stolen off ${ball.bowler}.`;
  }
  if (ball.extrasType === "leg_bye") {
    return `${overLabel} ${ball.extrasRuns} leg bye${ball.extrasRuns === 1 ? "" : "s"} off ${ball.bowler}.`;
  }
  if (ball.runsOffBat === 6) {
    return `${overLabel} SIX! ${ball.striker} launches ${ball.bowler} over the ropes.`;
  }
  if (ball.runsOffBat === 4) {
    return `${overLabel} FOUR! ${ball.striker} cracks ${ball.bowler} to the boundary.`;
  }
  if (ball.runsOffBat === 0) {
    return `${overLabel} Dot ball, tidy delivery from ${ball.bowler} to ${ball.striker}.`;
  }
  return `${overLabel} ${ball.striker} takes ${ball.runsOffBat} run${ball.runsOffBat === 1 ? "" : "s"} off ${ball.bowler}.`;
}

export async function generateAndBroadcastCommentary(ball: BallDTO): Promise<{ text: string; source: "ai" | "template" }> {
  const provider = getLLMProvider();
  const facts = {
    overLabel: `${ball.over - 1}.${ball.ballInOver}`,
    over: ball.over,
    ballInOver: ball.ballInOver,
    striker: ball.striker,
    nonStriker: ball.nonStriker,
    bowler: ball.bowler,
    runsOffBat: ball.runsOffBat,
    extrasType: ball.extrasType,
    extrasRuns: ball.extrasRuns,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    dismissalType: ball.dismissalType,
  };

  let text = templateCommentary(ball);
  let source: "ai" | "template" = "template";

  if (!provider.isMock) {
    try {
      const candidate = await provider.generate({
        system:
          "You are a lively cricket commentator. Write EXACTLY ONE crisp sentence (max 20 words) describing ONLY the single ball provided in JSON. Do NOT mention match totals, scores, wickets in hand, or any number not in the JSON.",
        user: JSON.stringify(facts),
        maxTokens: 100,
        temperature: 0.4,
        timeoutMs: 2500,
      });
      const singleLine = candidate.replace(/\s+/g, " ").trim().slice(0, 180);
      const check = validateGroundedNumbers(singleLine, facts);
      if (singleLine.length > 0 && check.ok) {
        text = singleLine;
        source = "ai";
      }
    } catch {
      // Fall back silently to template commentary
    }
  }

  try {
    await prisma.ball.update({
      where: { id: ball.id },
      data: { commentary: text, commentarySrc: source },
    });
  } catch (err) {
    console.error("Failed to save commentary for ball seq", ball.seq, err);
  }

  const hub = getWsHub();
  if (hub) {
    await hub.broadcast(ball.matchId, {
      type: "commentary",
      matchId: ball.matchId,
      seq: ball.seq,
      text,
      source,
    });
  }

  return { text, source };
}
