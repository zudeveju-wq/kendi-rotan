import {
  createCashflowEntry,
  createRecurringTemplate,
  isValidFirstOccurrenceCashflowId,
  type CashflowEntryInput,
  type RecurringCashflowTemplate,
  type RecurringCashflowTemplateInput,
} from "@/core/finance";
import { clearDemoState, markRealDataState } from "./demoDataMode";
import type { StoredAppState } from "./portfolioStoreDefaults";
import { parseStrictTryAmount } from "./tryAmountInput";

export interface PreparedLinkedCashflowCommit {
  cashflow: CashflowEntryInput;
  template: RecurringCashflowTemplate;
}

export interface LinkedCashflowIdFactory {
  createCashflowId: () => string;
  createTemplateId: () => string;
  nowIso: () => string;
}

function defaultIdFactory(): LinkedCashflowIdFactory {
  const stamp = () => `${Date.now().toString(36)}-${Math.floor(Math.random() * 1000).toString(36)}`;
  return {
    createCashflowId: () => `cf-${stamp()}`,
    createTemplateId: () => `tpl-${stamp()}`,
    nowIso: () => new Date().toISOString(),
  };
}

/**
 * Aynı form gönderimindeki manuel kayıt ve bağlı şablon girdilerini yazma veya demo onayı
 * öncesinde birlikte doğrular. Hata varsa hiçbir durum veya depolama değiştirilmez.
 */
export function validateLinkedCashflowAndTemplatePreflight(
  cashflowInput: Omit<CashflowEntryInput, "id">,
  templateInput: Omit<RecurringCashflowTemplateInput, "id">,
): {
  cashflow: Omit<CashflowEntryInput, "id">;
  template: Omit<RecurringCashflowTemplateInput, "id">;
} {
  const validatedCashflowAmount = parseStrictTryAmount(cashflowInput.amount, "Tutar");
  const validatedTemplateAmount = parseStrictTryAmount(templateInput.amount, "Tutar");
  const cf = createCashflowEntry({
    ...cashflowInput,
    amount: validatedCashflowAmount,
    id: "cf-preflight",
  });
  const tpl = createRecurringTemplate({
    ...templateInput,
    amount: validatedTemplateAmount,
    id: "tpl-preflight",
    firstOccurrenceCashflowId: cf.id,
  });
  if (tpl.startMonth !== cf.flowDate.slice(0, 7)) {
    throw new Error("Şablon başlangıç ayı ilk nakit akışı tarihiyle uyuşmalıdır.");
  }
  return {
    cashflow: { ...cashflowInput, amount: validatedCashflowAmount },
    template: { ...templateInput, amount: validatedTemplateAmount },
  };
}

/**
 * Manuel kayıt ve bağlı tekrarlayan şablonu kalıcı kimlikleriyle tek adımda hazırlar.
 */
export function prepareLinkedCashflowAndTemplate(
  cashflowInput: Omit<CashflowEntryInput, "id">,
  templateInput: Omit<RecurringCashflowTemplateInput, "id">,
  factory: LinkedCashflowIdFactory = defaultIdFactory(),
): PreparedLinkedCashflowCommit {
  const cashflowId = factory.createCashflowId();
  const templateId = factory.createTemplateId();
  if (!isValidFirstOccurrenceCashflowId(cashflowId)) {
    throw new Error("İlk oluşum nakit akışı kimliği geçersiz.");
  }
  const validatedCashflowAmount = parseStrictTryAmount(cashflowInput.amount, "Tutar");
  const validatedTemplateAmount = parseStrictTryAmount(templateInput.amount, "Tutar");
  const v = createCashflowEntry({
    ...cashflowInput,
    amount: validatedCashflowAmount,
    id: cashflowId,
    updatedAt: factory.nowIso(),
  });
  const template = createRecurringTemplate({
    ...templateInput,
    amount: validatedTemplateAmount,
    id: templateId,
    firstOccurrenceCashflowId: v.id,
  });
  if (template.startMonth !== v.flowDate.slice(0, 7)) {
    throw new Error("Şablon başlangıç ayı ilk nakit akışı tarihiyle uyuşmalıdır.");
  }
  const cashflow: CashflowEntryInput = {
    id: v.id,
    flowType: v.flowType,
    category: v.category,
    amount: v.amount,
    currency: v.currency,
    flowDate: v.flowDate,
    isRecurring: v.isRecurring,
    note: v.note,
    ...(v.updatedAt ? { updatedAt: v.updatedAt } : {}),
  };
  return { cashflow, template };
}

/**
 * Demo temizleme veya örnekleri koruma kararını, manuel kaydı ve bağlı şablonu
 * tek bir durum geçişinde (atomic state transition) uygular.
 */
export function applyLinkedCashflowCommitToState(
  prev: StoredAppState,
  prepared: PreparedLinkedCashflowCommit,
  options?: { clearDemoFirst?: boolean },
): StoredAppState {
  const base = options?.clearDemoFirst ? clearDemoState(prev) : markRealDataState(prev);
  return {
    ...base,
    isDemoData: false,
    cashflows: [...base.cashflows, prepared.cashflow],
    recurringTemplates: [...(base.recurringTemplates ?? []), prepared.template],
  };
}

export function buildNewCashflowEntry(
  input: Omit<CashflowEntryInput, "id">,
  factory: Pick<LinkedCashflowIdFactory, "createCashflowId" | "nowIso"> = defaultIdFactory(),
): CashflowEntryInput {
  const validatedAmount = parseStrictTryAmount(input.amount, "Tutar");
  const v = createCashflowEntry({
    ...input,
    amount: validatedAmount,
    id: factory.createCashflowId(),
    updatedAt: factory.nowIso(),
  });
  return {
    id: v.id,
    flowType: v.flowType,
    category: v.category,
    amount: v.amount,
    currency: v.currency,
    flowDate: v.flowDate,
    isRecurring: v.isRecurring,
    note: v.note,
    ...(v.updatedAt ? { updatedAt: v.updatedAt } : {}),
  };
}

export { validateRecurringTemplateLinks } from "@/core/finance";
