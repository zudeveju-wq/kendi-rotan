import {
  createDefaultState,
  DEFAULT_BES_SETTINGS,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import type { HoldingRecord, QuickEntryRecord } from "@/components/dashboard/recordTypes";

function makeHolding(id: string, symbol: string, overrides: Partial<HoldingRecord> = {}): HoldingRecord {
  return {
    id,
    symbol,
    name: `${symbol} Şirketi`,
    assetClass: "BIST",
    currency: "TRY",
    quantity: "10",
    marketValueTry: "1000.00",
    costTry: "800.00",
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

/** Her kayit turunden en az bir gecerli ornek tasiyan sentetik durum. */
export function makeRichState(): StoredAppState {
  const base = createDefaultState();
  const quickEntry: QuickEntryRecord = {
    id: "qe-1",
    holdingId: "h-1",
    kind: "CASH_ADD",
    amount: "500.00",
    tradeDate: "2026-12-02",
    quantity: "1",
    unitPrice: "500.00",
    fxAtTradeDate: "36.00",
    costTry: "500.00",
    costUsdHistorical: "13.89",
  };
  return {
    ...base,
    portfolios: [
      ...(base.portfolios ?? []),
      { id: "pf-ozel", name: "Özel Portföy", portfolioType: "uzun_vade" },
    ],
    holdings: [
      makeHolding("h-1", "THYAO.IS", {
        portfolioId: "pf-ozel",
        trades: [
          {
            id: "tr-1",
            side: "buy",
            tradeDate: "2026-12-01",
            quantity: "10",
            unitPrice: "80.00",
            feeAmount: "0.00",
            currency: "TRY",
            fxAtTradeDate: "36.00",
            costTry: "800.00",
            costUsdHistorical: "22.22",
          },
        ],
        corporateActions: [
          {
            id: "ca-1",
            kind: "bonus",
            effectiveDate: "2026-12-03",
            ratioNumerator: "1",
            ratioDenominator: "2",
            preQuantity: "10",
            postQuantity: "15",
            appliedAt: "2026-12-03T10:00:00.000Z",
          },
        ],
      }),
    ],
    cashflows: [
      {
        id: "cf-1",
        flowType: "VARIABLE_EXPENSE",
        category: "FOOD",
        amount: "100.00",
        currency: "TRY",
        flowDate: "2026-12-01",
        isRecurring: false,
        note: "Market",
      },
    ],
    customCashflowCategories: [{ id: "cat-1", name: "Evcil Hayvan", flow: "EXPENSE", color: "#10b981", createdAt: "2026-12-01T10:00:00.000Z" }],
    recurringTemplates: [
      {
        id: "rec-1",
        title: "İnternet",
        flowType: "VARIABLE_EXPENSE",
        category: "UTILITIES",
        currency: "TRY",
        dayOfMonth: 10,
        startMonth: "2026-01",
        endMonth: null,
        note: "",
        active: true,
        revisions: [{ effectiveFromMonth: "2026-01", amount: "450.00" }],
      },
    ],
    dividends: [
      {
        id: "div-1",
        symbol: "TUPRS.IS",
        payDate: "2026-11-15",
        grossAmount: "250.00",
        withholdingTax: "25.00",
        currency: "TRY",
        fxRateTry: "36.00",
      },
    ],
    besContracts: [
      {
        id: "bes-1",
        provider: "Anadolu Hayat",
        label: "Ana Sözleşme",
        startDate: "2022-01-01",
        funds: [{ symbol: "AH5", weightPercent: "100" }],
        stateContributionMode: "AMOUNT_ONLY",
        recurringPlan: {
          enabled: true,
          paused: false,
          amountTry: "2000.00",
          dayOfMonth: 5,
          paymentMethod: "BANK_ACCOUNT",
          settlementDays: 2,
          processedMonths: [],
        },
        participantPrincipalTry: "50000.00",
      },
    ],
    besPendingContributions: [
      {
        id: "besp-1",
        contractId: "bes-1",
        kind: "RECURRING",
        idempotencyKey: "k-1",
        amountTry: "2000.00",
        paymentDate: "2026-12-05",
        expectedSettlementDate: "2026-12-08",
        paymentMethod: "BANK_ACCOUNT",
        settlementDays: 2,
        status: "PENDING",
      },
    ],
    termDeposits: [
      {
        id: "td-1",
        bankName: "İş Bankası",
        currency: "TRY",
        principal: "100000.00",
        annualGrossRate: "45.00",
        withholdingTaxRate: "15.00",
        startDate: "2026-11-01",
        maturityDate: "2026-12-03",
        status: "active",
        updatedAt: "2026-11-01T10:00:00.000Z",
      },
    ],
    debts: [
      {
        id: "debt-1",
        title: "Konut Kredisi",
        institution: "Garanti",
        kind: "loan",
        currency: "TRY",
        remainingAmount: "250000.00",
        includeInNetWorth: true,
        autoPayEnabled: false,
        autoPostToCashflow: false,
        processedMonths: [],
        status: "active",
        updatedAt: "2026-12-01T10:00:00.000Z",
      },
    ],
    netWorthSnapshots: [
      { month: "2026-11", netWorth: "400000.00", currency: "TRY", fingerprint: "fp-11" },
      { month: "2026-12", netWorth: "430000.00", currency: "TRY", fingerprint: "fp-12" },
    ],
    quickEntries: [quickEntry],
    besSettings: { ...DEFAULT_BES_SETTINGS, tenureYears: "6" },
    besBasketTemplate: {
      funds: [{ symbol: "AH5", weightPercent: "100" }],
      includeStateContribution: true,
      stateSymbol: "AED",
    },
    includeDebtsInNetWorth: true,
    fireSettings: { annualExpense: "600000", withdrawalRate: "0.04", expectedRealReturn: "0.05" },
  };
}
