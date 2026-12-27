import type {
  BesContract,
  BesPendingContribution,
  CashflowEntryInput,
  CorporateActionRecord,
  CustomPortfolio,
  DebtRecord,
  DividendRecordInput,
  PortfolioTradeRecord,
  RecurringCashflowTemplate,
  TermDepositRecord,
} from "@/core/finance";
import {
  ASSET_CLASS_LABELS,
  DEBT_KIND_LABELS,
  FUND_SUB_TYPE_LABELS,
  TL_SUB_TYPE_LABELS,
  type AssetSubType,
  type DebtClosedReason,
} from "@/core/finance";
import type { HoldingRecord, QuickEntryRecord } from "@/components/dashboard/recordTypes";
import type { BesBasketTemplate, BesSettings, StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import {
  CASHFLOW_TYPE_OPTIONS,
  cashflowCategoryLabel,
  ratioToPercentInput,
} from "@/components/fire/cashflowLabels";
import type { CustomCashflowCategory } from "@/components/fire/customCashflowCategories";
import {
  BES_PENDING_STATUS_LABELS,
  CORPORATE_ACTION_LABELS,
  decimalsEqual,
  formatFundsText,
  normalizeDecimalForDiff,
  portfolioTypeLabel,
} from "./backupDiffFormatters";
import { compareFields, dateText, describeMonthListChange, money, percent, quantity, text, unitPrice, yesNo } from "./backupDiffFieldValues";
import type { BackupDiffFieldChange, BackupDiffFieldValue } from "./backupDiffTypes";

/** Kimlik yerine ad gosterebilmek icin iki tarafin adlandirma kaynaklari. */
export interface DiffNameContext {
  categories: ReadonlyArray<CustomCashflowCategory>;
  portfolios: ReadonlyArray<CustomPortfolio>;
  contracts: ReadonlyArray<BesContract>;
  holdings: ReadonlyArray<HoldingRecord>;
}

const DEBT_CLOSED_REASON_LABELS: Record<DebtClosedReason, string> = {
  paid_off: "Tamamı ödendi",
  early_closed: "Erken kapatıldı",
  refunded: "İade edildi",
};

function subTypeLabel(subType: AssetSubType | undefined): string {
  if (!subType) return "";
  if (Object.hasOwn(TL_SUB_TYPE_LABELS, subType)) {
    return TL_SUB_TYPE_LABELS[subType as keyof typeof TL_SUB_TYPE_LABELS];
  }
  if (Object.hasOwn(FUND_SUB_TYPE_LABELS, subType)) {
    return FUND_SUB_TYPE_LABELS[subType as keyof typeof FUND_SUB_TYPE_LABELS];
  }
  return subType;
}

function holdingNameById(ctx: DiffNameContext, id: string | undefined): BackupDiffFieldValue {
  if (!id) return text("");
  const h = ctx.holdings.find((item) => item.id === id);
  if (!h) return text("Bilinmeyen kayıt");
  const label =
    h.name && h.name.trim().toUpperCase() !== h.symbol.trim().toUpperCase()
      ? `${h.symbol} — ${h.name.trim()}`
      : h.symbol;
  const portfolio = ctx.portfolios.find((item) => item.id === h.portfolioId)?.name;
  return text(portfolio ? `${label} · ${portfolio}` : label);
}

function flowTypeLabel(flowType: string): string {
  const normalized = flowType.toUpperCase();
  return CASHFLOW_TYPE_OPTIONS.find((option) => option.value === normalized)?.label ?? "Diğer";
}

function nameById(
  items: ReadonlyArray<{ id: string; name: string }>,
  id: string | undefined,
): BackupDiffFieldValue {
  if (!id) return text("");
  return text(items.find((item) => item.id === id)?.name ?? "Bilinmeyen kayıt");
}

function contractNames(ctx: DiffNameContext): Array<{ id: string; name: string }> {
  return ctx.contracts.map((c) => ({ id: c.id, name: `${c.provider} (${c.label})` }));
}

export function describeCashflowChanges(
  prev: CashflowEntryInput,
  next: CashflowEntryInput,
  ctx: DiffNameContext,
): BackupDiffFieldChange[] {
  return compareFields(prev, next, [
    ["Tutar", (c) => money(c.amount, c.currency)],
    ["Tür", (c) => text(flowTypeLabel(c.flowType))],
    ["Kategori", (c) => text(cashflowCategoryLabel(c.category, ctx.categories))],
    ["Tarih", (c) => text(c.flowDate)],
    ["Düzenli", (c) => yesNo(c.isRecurring)],
    ["Not", (c) => text(c.note)],
  ]);
}

export function describeHoldingChanges(
  prev: HoldingRecord,
  next: HoldingRecord,
  ctx: DiffNameContext,
): BackupDiffFieldChange[] {
  return compareFields(prev, next, [
    ["Değer", (h) => money(h.marketValueTry)],
    ["Adet", (h) => quantity(h.quantity)],
    ["Maliyet", (h) => money(h.costTry)],
    ["Alış fiyatı", (h) => unitPrice(h.unitPrice, h.currency)],
    ["Sembol", (h) => text(h.symbol)],
    ["Ad", (h) => text(h.name)],
    ["Portföy", (h) => nameById(ctx.portfolios, h.portfolioId)],
    ["BES sözleşmesi", (h) => nameById(contractNames(ctx), h.besContractId)],
    ["Alış tarihi", (h) => text(h.tradeDate)],
    ["Varlık sınıfı", (h) => text(ASSET_CLASS_LABELS[h.assetClass])],
    ["Alt tür", (h) => text(subTypeLabel(h.subType))],
    ["Para birimi", (h) => text(h.currency)],
    ["Alış günü dolar kuru", (h) => text(normalizeDecimalForDiff(h.fxAtTradeDate))],
    ["Dolar maliyeti", (h) => money(h.costUsdHistorical, "USD")],
    ["Devlet katkısı", (h) => yesNo(h.isBesStateContribution)],
  ]);
}

export function describeTradeChanges(prev: PortfolioTradeRecord, next: PortfolioTradeRecord): BackupDiffFieldChange[] {
  return compareFields(prev, next, [
    ["İşlem", (t) => text(t.side === "buy" ? "Alış" : "Satış")],
    ["Adet", (t) => quantity(t.quantity)],
    ["Birim fiyat", (t) => unitPrice(t.unitPrice, t.currency)],
    ["Komisyon", (t) => money(t.feeAmount ?? "0", t.currency)],
    ["Para birimi", (t) => text(t.currency)],
    ["Tarih", (t) => text(t.tradeDate)],
    ["Dolar kuru", (t) => text(normalizeDecimalForDiff(t.fxAtTradeDate))],
    ["Not", (t) => text(t.note)],
    ["Mükerrer kayıt koruması", (t) => yesNo(Boolean(t.importFingerprint))],
    ["Dış işlem numarası", (t) => text(t.externalId)],
  ]);
}

export function describeCorporateActionChanges(
  prev: CorporateActionRecord,
  next: CorporateActionRecord,
): BackupDiffFieldChange[] {
  const ratio = (a: CorporateActionRecord) =>
    `${normalizeDecimalForDiff(a.ratioNumerator)}/${normalizeDecimalForDiff(a.ratioDenominator)}`;
  return compareFields(prev, next, [
    ["Oran", (a) => text(ratio(a))],
    ["Oran (%)", (a) => percent(a.ratePct)],
    ["İşlem", (a) => text(CORPORATE_ACTION_LABELS[a.kind])],
    ["Tarih", (a) => text(a.effectiveDate)],
    ["Rüçhan fiyatı", (a) => unitPrice(a.subscriptionPrice, "TRY")],
    ["Komisyon", (a) => money(a.commission, "TRY")],
    ["Dolar kuru", (a) => text(normalizeDecimalForDiff(a.usdTryRate))],
    ["İşlem öncesi adet", (a) => quantity(a.preQuantity)],
    ["İşlem sonrası adet", (a) => quantity(a.postQuantity)],
    ["Not", (a) => text(a.note)],
  ]);
}

export function describeDebtChanges(
  prev: DebtRecord,
  next: DebtRecord,
  ctx: DiffNameContext,
): BackupDiffFieldChange[] {
  const fields = compareFields(prev, next, [
    ["Kalan borç", (d) => money(d.remainingAmount, d.currency)],
    ["Aylık ödeme", (d) => money(d.monthlyPayment, d.currency)],
    ["Para birimi", (d) => text(d.currency)],
    ["Kategori", (d) => text(d.categoryId ? cashflowCategoryLabel(d.categoryId, ctx.categories) : "")],
    ["Kalan taksit", (d) => text(d.remainingInstallments)],
    ["Toplam taksit", (d) => text(d.totalInstallments)],
    ["Ödeme günü", (d) => text(d.dueDay)],
    ["İlk ödeme tarihi", (d) => text(d.firstDueDate)],
    ["Durum", (d) => text(d.status === "paid" ? "Ödendi" : "Sürüyor")],
    ["Kapanma nedeni", (d) => text(d.closedReason ? DEBT_CLOSED_REASON_LABELS[d.closedReason] : "")],
    ["Ödenme tarihi", (d) => dateText(d.paidAt)],
    ["Ad", (d) => text(d.title)],
    ["Kurum", (d) => text(d.institution)],
    ["Tür", (d) => text(DEBT_KIND_LABELS[d.kind])],
    ["Net varlıktan düşülmesi", (d) => yesNo(d.includeInNetWorth)],
    ["Otomatik ödeme", (d) => yesNo(d.autoPayEnabled)],
    ["Gidere işleme", (d) => yesNo(d.autoPostToCashflow)],
    ["Not", (d) => text(d.note)],
  ]);
  return [...fields, ...describeMonthListChange("Ödenen aylar", prev.processedMonths, next.processedMonths)];
}

export function describeTermDepositChanges(prev: TermDepositRecord, next: TermDepositRecord): BackupDiffFieldChange[] {
  return compareFields(prev, next, [
    ["Anapara", (t) => money(t.principal, t.currency)],
    ["Para birimi", (t) => text(t.currency)],
    ["Faiz oranı", (t) => percent(t.annualGrossRate)],
    ["Stopaj oranı", (t) => percent(t.withholdingTaxRate)],
    ["Başlangıç", (t) => text(t.startDate)],
    ["Vade sonu", (t) => text(t.maturityDate)],
    ["Durum", (t) => text(t.status === "closed" ? "Kapandı" : "Sürüyor")],
    ["Kapanış tarihi", (t) => dateText(t.closedAt)],
    ["Banka", (t) => text(t.bankName)],
    ["Not", (t) => text(t.note)],
  ]);
}

export function describeBesContractChanges(
  prev: BesContract,
  next: BesContract,
  ctx: DiffNameContext,
): BackupDiffFieldChange[] {
  const fields = compareFields(prev, next, [
    ["Ödenen anapara", (c) => money(c.participantPrincipalTry)],
    ["Aylık ödeme", (c) => money(c.recurringPlan.amountTry)],
    ["Ödeme günü", (c) => text(c.recurringPlan.dayOfMonth)],
    ["Ödeme yöntemi", (c) => text(c.recurringPlan.paymentMethod === "CREDIT_CARD" ? "Kredi kartı" : "Banka hesabı")],
    ["Düzenli ödeme", (c) => text(!c.recurringPlan.enabled ? "Kapalı" : c.recurringPlan.paused ? "Duraklatıldı" : "Açık")],
    ["Fona geçiş süresi", (c) => text(`${c.recurringPlan.settlementDays} gün`)],
    ["Fonlar", (c) => text(formatFundsText(c.funds))],
    ["Devlet katkısı anaparası", (c) => money(c.statePrincipalTry)],
    ["Bekleyen ödeme", (c) => money(c.pendingContributionTry)],
    ["Şirket", (c) => text(c.provider)],
    ["Ad", (c) => text(c.label)],
    ["Başlangıç", (c) => text(c.startDate)],
    ["Devlet katkısı takibi", (c) => text(c.stateContributionMode === "FUND_UNIT" ? "Fon adediyle" : "Tutarla")],
    ["Devlet katkısı fonu", (c) => text(c.stateSymbol)],
    ["Emeklilik hakkı", (c) => yesNo(c.retirementEligible)],
    ["Portföy", (c) => nameById(ctx.portfolios, c.portfolioId)],
  ]);
  return [...fields, ...describeMonthListChange(
    "İşlenen aylar",
    prev.recurringPlan.processedMonths,
    next.recurringPlan.processedMonths,
  )];
}

export function describeBesPendingChanges(
  prev: BesPendingContribution,
  next: BesPendingContribution,
  ctx: DiffNameContext,
): BackupDiffFieldChange[] {
  return compareFields(prev, next, [
    ["Tutar", (p) => money(p.amountTry)],
    ["Durum", (p) => text(BES_PENDING_STATUS_LABELS[p.status])],
    ["Ödeme tarihi", (p) => text(p.paymentDate)],
    ["Beklenen fona geçiş", (p) => text(p.expectedSettlementDate)],
    ["Fona geçiş tarihi", (p) => text(p.settledDate)],
    ["Ödeme yöntemi", (p) => text(p.paymentMethod === "CREDIT_CARD" ? "Kredi kartı" : "Banka hesabı")],
    ["Fona geçiş süresi", (p) => text(`${p.settlementDays} gün`)],
    ["Ödeme türü", (p) => text(p.kind === "RECURRING" ? "Düzenli" : "Ek ödeme")],
    ["BES sözleşmesi", (p) => nameById(contractNames(ctx), p.contractId)],
    ["Not", (p) => text(p.note)],
  ]);
}

function describeTemplateRevisionChanges(
  prev: RecurringCashflowTemplate,
  next: RecurringCashflowTemplate,
): BackupDiffFieldChange[] {
  const changes: BackupDiffFieldChange[] = [];
  const prevByMonth = new Map(prev.revisions.map((r) => [r.effectiveFromMonth, r.amount]));
  const nextByMonth = new Map(next.revisions.map((r) => [r.effectiveFromMonth, r.amount]));
  const allMonths = Array.from(new Set([...prevByMonth.keys(), ...nextByMonth.keys()])).sort();
  for (const month of allMonths) {
    const prevAmt = prevByMonth.get(month);
    const nextAmt = nextByMonth.get(month);
    if (prevAmt === undefined && nextAmt !== undefined) {
      changes.push({ label: `Tutar (${month})`, previous: text(""), next: money(nextAmt, next.currency) });
    } else if (prevAmt !== undefined && nextAmt === undefined) {
      changes.push({ label: `Tutar (${month})`, previous: money(prevAmt, prev.currency), next: text("") });
    } else if (prevAmt !== undefined && nextAmt !== undefined && (!decimalsEqual(prevAmt, nextAmt) || prev.currency !== next.currency)) {
      changes.push({
        label: `Tutar (${month})`,
        previous: money(prevAmt, prev.currency),
        next: money(nextAmt, next.currency),
      });
    }
  }
  return changes;
}

export function describeTemplateChanges(
  prev: RecurringCashflowTemplate,
  next: RecurringCashflowTemplate,
  ctx: DiffNameContext,
): BackupDiffFieldChange[] {
  const base = compareFields(prev, next, [
    ["Ayın günü", (t) => text(t.dayOfMonth)],
    ["Para birimi", (t) => text(t.currency)],
    ["Durum", (t) => text(t.active ? "Açık" : "Duraklatıldı")],
    ["Başlangıç", (t) => text(t.startMonth)],
    ["Bitiş", (t) => text(t.endMonth)],
    ["Ad", (t) => text(t.title)],
    ["Tür", (t) => text(flowTypeLabel(t.flowType))],
    ["Kategori", (t) => text(cashflowCategoryLabel(t.category, ctx.categories))],
    ["Not", (t) => text(t.note)],
    ["İlk ay kaydıyla bağlantı", (t) => text(t.firstOccurrenceCashflowId ? "Var" : "")],
  ]);
  return [...describeTemplateRevisionChanges(prev, next), ...base];
}

export function describeDividendChanges(prev: DividendRecordInput, next: DividendRecordInput): BackupDiffFieldChange[] {
  return compareFields(prev, next, [
    ["Brüt tutar", (d) => money(d.grossAmount, d.currency)],
    ["Stopaj", (d) => money(d.withholdingTax ?? "0", d.currency)],
    ["Para birimi", (d) => text(d.currency)],
    ["Ödeme tarihi", (d) => text(d.payDate)],
    ["Sembol", (d) => text(d.symbol)],
    ["Kur", (d) => text(normalizeDecimalForDiff(d.fxRateTry ?? "1"))],
    ["Not", (d) => text(d.notes)],
  ]);
}

export function describePortfolioChanges(prev: CustomPortfolio, next: CustomPortfolio): BackupDiffFieldChange[] {
  return compareFields(prev, next, [
    ["Ad", (p) => text(p.name)],
    ["Portföy türü", (p) => text(portfolioTypeLabel(p.portfolioType))],
  ]);
}

export function describeCategoryChanges(
  prev: CustomCashflowCategory,
  next: CustomCashflowCategory,
): BackupDiffFieldChange[] {
  const changes = compareFields(prev, next, [
    ["Ad", (c) => text(c.name)],
    ["Tür", (c) => text(c.flow === "INCOME" ? "Gelir" : "Gider")],
  ]);
  if (prev.color !== next.color) {
    changes.push({ label: "Renk", previous: text("Eski renk"), next: text("Yeni renk") });
  }
  return changes;
}

export function describeQuickEntryChanges(
  prev: QuickEntryRecord,
  next: QuickEntryRecord,
  ctx: DiffNameContext,
): BackupDiffFieldChange[] {
  return compareFields(prev, next, [
    ["Tutar", (q) => money(q.amount)],
    ["Varlık", (q) => holdingNameById(ctx, q.holdingId)],
    ["Tür", (q) => text(q.kind === "CASH_ADD" ? "Nakit Ekleme" : "Hızlı Varlık Alımı")],
    ["Tarih", (q) => text(q.tradeDate)],
    ["Adet", (q) => quantity(q.quantity)],
    ["Birim fiyat", (q) => unitPrice(q.unitPrice, "TRY")],
    ["Maliyet", (q) => money(q.costTry)],
    ["Dolar kuru", (q) => text(normalizeDecimalForDiff(q.fxAtTradeDate))],
    ["Dolar maliyeti", (q) => money(q.costUsdHistorical, "USD")],
  ]);
}

export function describeBesBasketChanges(
  prev: BesBasketTemplate | null | undefined,
  next: BesBasketTemplate | null | undefined,
): BackupDiffFieldChange[] {
  return compareFields(prev, next, [
    ["Fonlar", (b) => text(b && b.funds.length > 0 ? formatFundsText(b.funds) : "Tanımlı değil")],
    ["Devlet katkısı", (b) => yesNo(b?.includeStateContribution)],
    ["Devlet katkısı fonu", (b) => text(b?.stateSymbol)],
  ]);
}

export function describeFireSettingsChanges(
  prev: StoredAppState["fireSettings"],
  next: StoredAppState["fireSettings"],
): BackupDiffFieldChange[] {
  return compareFields(prev, next, [
    ["Yıllık gider", (f) => money(f.annualExpense)],
    ["Çekim oranı", (f) => percent(ratioToPercentInput(f.withdrawalRate))],
    ["Beklenen reel getiri", (f) => percent(ratioToPercentInput(f.expectedRealReturn))],
  ]);
}

export function describeBesSettingsChanges(prev: BesSettings, next: BesSettings): BackupDiffFieldChange[] {
  return compareFields(prev, next, [
    ["Sistemde geçen yıl", (b) => text(normalizeDecimalForDiff(b.tenureYears))],
    ["Emeklilik", (b) => text(b.isRetired ? "Emekli" : "Emekli değil")],
    ["Yıllık brüt asgari ücret", (b) => money(b.annualGrossMinimumWage)],
  ]);
}
