import Decimal from "decimal.js";
import { parseFiniteDecimal } from "./fireEngine";
import type { DecimalInput } from "./index";
import {
  formatScale,
  requireNonNegativeDecimal,
  requirePositiveDecimal,
} from "./trValidation";
import type { NumericString } from "./types";

const ONE = new Decimal(1);
const HUNDRED = new Decimal(100);
const MINUS_HUNDRED = new Decimal(-100);

export interface CpiSeriesPoint {
  periodMonth: string;
  monthlyChangePct?: DecimalInput;
  indexValue?: DecimalInput;
}

export interface RealPortfolioReturnInput {
  initialValueTry: DecimalInput;
  endingNominalValueTry: DecimalInput;
  inflationPct?: DecimalInput;
  startCpiIndex?: DecimalInput;
  endCpiIndex?: DecimalInput;
}

export interface RealPortfolioReturnResult {
  initialValueTry: NumericString;
  endingNominalValueTry: NumericString;
  nominalGainTry: NumericString;
  nominalReturnPct: NumericString;
  inflationPct: NumericString;
  realEndingValueTry: NumericString;
  realGainTry: NumericString;
  realReturnPct: NumericString;
  purchasingPowerErosionTry: NumericString;
  beatInflation: boolean;
}

/**
 * Fisher denklemi ile nominal getiri ve TUFE enflasyonundan reel getiriyi (%) hesaplar.
 * ((1 + nominal/100) / (1 + enflasyon/100) - 1) * 100
 */
export function calculateRealReturnRate(
  nominalReturnPct: DecimalInput,
  inflationPct: DecimalInput,
): NumericString {
  const nominal = parseFiniteDecimal(nominalReturnPct, "Nominal getiri (%)");
  const inflation = parseFiniteDecimal(inflationPct, "Enflasyon orani (%)");

  if (nominal.lt(MINUS_HUNDRED)) {
    throw new Error("Nominal getiri -%100'den kucuk olamaz.");
  }
  if (inflation.lte(MINUS_HUNDRED)) {
    throw new Error("Enflasyon orani -%100'den buyuk olmalidir.");
  }

  const nominalFactor = ONE.plus(nominal.div(HUNDRED));
  const inflationFactor = ONE.plus(inflation.div(HUNDRED));
  const realPct = nominalFactor.div(inflationFactor).minus(ONE).mul(HUNDRED);

  return formatScale(realPct, 4);
}

/**
 * Baslangic ve bitis TUFE endeks degerlerinden donemsel enflasyonu (%) hesaplar.
 */
export function calculateInflationFromCpiIndex(
  startIndex: DecimalInput,
  endIndex: DecimalInput,
): NumericString {
  const start = requirePositiveDecimal(startIndex, "Baslangic TUFE endeksi");
  const end = requirePositiveDecimal(endIndex, "Bitis TUFE endeksi");
  const pct = end.div(start).minus(ONE).mul(HUNDRED);
  return formatScale(pct, 4);
}

/**
 * Aylik TUFE degisim yuzdelerini bilesik olarak carparak donem enflasyonunu (%) hesaplar.
 */
export function compoundMonthlyInflation(
  monthlyChangePcts: ReadonlyArray<DecimalInput>,
): NumericString {
  if (monthlyChangePcts.length === 0) {
    throw new Error("En az bir aylik TUFE degisim orani gereklidir.");
  }

  let factor = ONE;
  for (const rawPct of monthlyChangePcts) {
    const pct = parseFiniteDecimal(rawPct, "Aylik TUFE degisimi (%)");
    if (pct.lte(MINUS_HUNDRED)) {
      throw new Error("Aylik TUFE degisimi -%100'den buyuk olmalidir.");
    }
    factor = factor.mul(ONE.plus(pct.div(HUNDRED)));
  }

  return formatScale(factor.minus(ONE).mul(HUNDRED), 4);
}

/**
 * Portfoyun nominal ve TUFE'den arindirilmis reel getirisini, satin alma gucu etkisini hesaplar.
 */
export function calculateRealPortfolioReturn(
  input: RealPortfolioReturnInput,
): RealPortfolioReturnResult {
  const initial = requirePositiveDecimal(input.initialValueTry, "Baslangic portfoy degeri");
  const endingNominal = requireNonNegativeDecimal(
    input.endingNominalValueTry,
    "Donem sonu nominal deger",
  );

  let inflationDecimal: Decimal;
  if (input.inflationPct !== undefined) {
    inflationDecimal = parseFiniteDecimal(input.inflationPct, "Enflasyon orani (%)");
    if (inflationDecimal.lte(MINUS_HUNDRED)) {
      throw new Error("Enflasyon orani -%100'den buyuk olmalidir.");
    }
  } else if (input.startCpiIndex !== undefined && input.endCpiIndex !== undefined) {
    inflationDecimal = new Decimal(
      calculateInflationFromCpiIndex(input.startCpiIndex, input.endCpiIndex),
    );
  } else {
    throw new Error(
      "Enflasyon orani veya baslangic/bitis TUFE endeks degerleri saglanmalidir.",
    );
  }

  const nominalGain = endingNominal.minus(initial);
  const nominalReturnPct = endingNominal.div(initial).minus(ONE).mul(HUNDRED);
  const inflationFactor = ONE.plus(inflationDecimal.div(HUNDRED));
  const realEnding = endingNominal.div(inflationFactor);
  const realGain = realEnding.minus(initial);
  const realReturnPct = new Decimal(calculateRealReturnRate(nominalReturnPct, inflationDecimal));
  const purchasingPowerErosion = endingNominal.minus(realEnding);

  return {
    initialValueTry: formatScale(initial, 2),
    endingNominalValueTry: formatScale(endingNominal, 2),
    nominalGainTry: formatScale(nominalGain, 2),
    nominalReturnPct: formatScale(nominalReturnPct, 4),
    inflationPct: formatScale(inflationDecimal, 4),
    realEndingValueTry: formatScale(realEnding, 2),
    realGainTry: formatScale(realGain, 2),
    realReturnPct: formatScale(realReturnPct, 4),
    purchasingPowerErosionTry: formatScale(purchasingPowerErosion, 2),
    beatInflation: realReturnPct.gt(0),
  };
}
