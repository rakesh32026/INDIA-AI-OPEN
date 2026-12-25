import type { InningsSummaryDTO } from "@krikbuzz/shared";
import { computeInningsScore } from "@krikbuzz/shared";
import { getLLMProvider } from "../ai/llmProvider";
import { validateGroundedNumbers } from "../ai/numberGuard";
import { prisma } from "../db";
import { getWsHub } from "../ws/hub";
import { ballRowToDto } from "./matchService";

function buildTemplateSummary(params: {
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
  topBatter: { name: string; runs: number; balls: number } | null;
  topBowler: { name: string; wickets: number; runsConceded: number } | null;
  extrasTotal: number;
  fours: number;
  sixes: number;
}): { summary: string; highlights: string[] } {
  const summary = `${params.battingTeam} posted ${params.runs}/${params.wickets} in ${params.overs} overs (RR ${params.runRate}) in innings ${params.innings}.`;
  const h1 = params.topBatter
    ? `Top scorer: ${params.topBatter.name} with ${params.topBatter.runs} off ${params.topBatter.balls} balls.`
    : `No batter scored runs in innings ${params.innings}.`;
  const h2 = params.topBowler
    ? `Best bowling: ${params.topBowler.name} took ${params.topBowler.wickets} wicket${params.topBowler.wickets === 1 ? "" : "s"} for ${params.topBowler.runsConceded} runs.`
    : `${params.bowlingTeam} kept things tight across ${params.overs} overs.`;
  const h3 = `Boundary count: ${params.fours} fours, ${params.sixes} sixes, and ${params.extrasTotal} extras.`;
  return { summary, highlights: [h1, h2, h3] };
}

export async function generateAndBroadcastInningsSummary(params: {
  matchId: string;
  loopNumber: number;
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
}): Promise<InningsSummaryDTO> {
  const rows = await prisma.ball.findMany({
    where: { matchId: params.matchId, loopNumber: params.loopNumber, innings: params.innings },
    orderBy: { seq: "asc" },
  });
  const score = computeInningsScore(rows.map(ballRowToDto));

  const topBatter = [...score.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] ?? null;
  const topBowler =
    [...score.bowlers].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0] ?? null;
  const fours = score.batters.reduce((s, b) => s + b.fours, 0);
  const sixes = score.batters.reduce((s, b) => s + b.sixes, 0);

  const facts = {
    innings: params.innings,
    battingTeam: params.battingTeam,
    bowlingTeam: params.bowlingTeam,
    runs: score.runs,
    wickets: score.wickets,
    overs: score.overs,
    runRate: score.runRate,
    extrasTotal: score.extras.total,
    fours,
    sixes,
    topBatter: topBatter ? { name: topBatter.name, runs: topBatter.runs, balls: topBatter.balls } : null,
    topBowler: topBowler
      ? { name: topBowler.name, wickets: topBowler.wickets, runsConceded: topBowler.runsConceded }
      : null,
  };

  let { summary, highlights } = buildTemplateSummary(facts);
  let source: "ai" | "template" = "template";

  const provider = getLLMProvider();
  if (!provider.isMock) {
    try {
      const raw = await provider.generate({
        system:
          'Summarize the completed cricket innings using ONLY the provided JSON facts. Return valid JSON: {"summary":"1 sentence","highlights":["point 1","point 2","point 3"]} with EXACTLY 3 highlights. Do NOT invent any number not in the JSON.',
        user: JSON.stringify(facts),
        maxTokens: 200,
        temperature: 0.3,
        timeoutMs: 3500,
      });
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as { summary?: string; highlights?: string[] };
        if (
          typeof parsed.summary === "string" &&
          Array.isArray(parsed.highlights) &&
          parsed.highlights.length === 3 &&
          parsed.highlights.every((h) => typeof h === "string" && h.trim().length > 0)
        ) {
          const combinedText = `${parsed.summary} ${parsed.highlights.join(" ")}`;
          if (validateGroundedNumbers(combinedText, facts).ok) {
            summary = parsed.summary.trim();
            highlights = parsed.highlights.map((h) => h.trim());
            source = "ai";
          }
        }
      }
    } catch {
      // Fall back to deterministic template summary
    }
  }

  const saved = await prisma.inningsSummary.upsert({
    where: {
      matchId_loopNumber_innings: {
        matchId: params.matchId,
        loopNumber: params.loopNumber,
        innings: params.innings,
      },
    },
    update: { summary, highlights, source },
    create: {
      matchId: params.matchId,
      loopNumber: params.loopNumber,
      innings: params.innings,
      summary,
      highlights,
      source,
    },
  });

  const dto: InningsSummaryDTO = {
    id: saved.id,
    matchId: saved.matchId,
    loopNumber: saved.loopNumber,
    innings: saved.innings,
    summary: saved.summary,
    highlights: saved.highlights,
    source: saved.source === "ai" ? "ai" : "template",
    createdAt: saved.createdAt.toISOString(),
  };

  const hub = getWsHub();
  if (hub) {
    await hub.broadcast(params.matchId, { type: "innings_summary", matchId: params.matchId, summary: dto });
  }

  return dto;
}
