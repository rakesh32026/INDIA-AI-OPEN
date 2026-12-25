import type { PredictionBucket, PrismaBucketEnum } from "./index";

export const PREDICTION_BUCKETS: readonly PredictionBucket[] = ["0-5", "6-10", "11+"] as const;

const TO_PRISMA: Record<PredictionBucket, PrismaBucketEnum> = {
  "0-5": "B_0_5",
  "6-10": "B_6_10",
  "11+": "B_11_P",
};

const FROM_PRISMA: Record<PrismaBucketEnum, PredictionBucket> = {
  B_0_5: "0-5",
  B_6_10: "6-10",
  B_11_P: "11+",
};

export function toPrismaBucket(bucket: PredictionBucket): PrismaBucketEnum {
  const mapped = TO_PRISMA[bucket];
  if (!mapped) throw new Error(`Invalid prediction bucket: ${String(bucket)}`);
  return mapped;
}

export function fromPrismaBucket(enumVal: PrismaBucketEnum): PredictionBucket {
  const mapped = FROM_PRISMA[enumVal];
  if (!mapped) throw new Error(`Invalid Prisma bucket enum: ${String(enumVal)}`);
  return mapped;
}

export function classifyRunsBucket(totalRunsInOver: number): PredictionBucket {
  if (totalRunsInOver <= 5) return "0-5";
  if (totalRunsInOver <= 10) return "6-10";
  return "11+";
}

export function scorePrediction(
  predicted: PredictionBucket,
  actualRunsInOver: number,
): { actualBucket: PredictionBucket; points: number } {
  const actualBucket = classifyRunsBucket(actualRunsInOver);
  const predIdx = PREDICTION_BUCKETS.indexOf(predicted);
  const actualIdx = PREDICTION_BUCKETS.indexOf(actualBucket);
  const diff = Math.abs(predIdx - actualIdx);
  const points = diff === 0 ? 10 : diff === 1 ? 3 : 0;
  return { actualBucket, points };
}
